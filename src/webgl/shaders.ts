// ============================================================
// 自定义 PBR Shader（GLSL ES 3.00 / WebGL2）
//  - 皮革：程序化 fbm 粒面（随 mm 坐标连续，折弯处纹理跟着走）
//  - 压纹：CPU 生成的法线图 + 高度图，Sobel 边缘压痕阴影 / AO
//  - 箔材：Cook-Torrance GGX 金属 BRDF + 等距环境反射，
//    金/银/镭射三种；镭射按视角菲涅耳做薄膜干涉变色
//  - 金属箔高光由视线/反射向量驱动，相机转动时高光随视角移动
// ============================================================

export const MAIN_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aDesignUv;
layout(location=3) in vec2 aLeatherUv;

uniform mat4 uProj;
uniform mat4 uView;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vDesignUv;
out vec2 vLeatherUv;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vDesignUv = aDesignUv;
  vLeatherUv = aLeatherUv;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}
`;

export const MAIN_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vDesignUv;
in vec2 vLeatherUv;

out vec4 fragColor;

uniform vec3 uCamPos;
uniform vec3 uLeatherColor;   // linear
uniform float uGrain;         // 0..1 纹理强度
uniform float uGrainScale;    // mm 特征尺度
uniform float uGloss;         // 0..1
uniform int uMatType;         // 0=设计面(皮革+压纹+箔) 1=纯皮革 2=纯色实体(线/五金)
uniform vec3 uSolidColor;
uniform float uSolidRough;
uniform float uSolidMetal;

uniform sampler2D uHeight;
uniform sampler2D uNormalMap;
uniform sampler2D uFoilMask;
uniform sampler2D uEnv;
uniform int uDesignEnabled;

uniform vec3 uGoldColor;
uniform vec3 uSilverColor;

uniform vec3 uLightDir[3];    // 表面 -> 光源 方向
uniform vec3 uLightColor[3];
uniform float uLightIntensity[3];

uniform float uTime;

const float PI = 3.14159265359;

// ---------- 程序化噪声 ----------
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    v += amp * vnoise(p);
    p = p * 2.03 + vec2(11.7, 7.3);
    amp *= 0.5;
  }
  return v;
}

// 皮革粒面高度（mm 坐标）
float leatherHeight(vec2 uvMm) {
  float gs = max(uGrainScale, 0.22);
  float big = fbm(uvMm / gs * 1.35);
  float fine = fbm(uvMm / max(gs * 0.28, 0.08) + 31.7);
  return big * 0.72 + fine * 0.28;
}

vec2 equirectUv(vec3 d) {
  return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
}

vec3 sampleEnv(vec3 d) {
  return texture(uEnv, equirectUv(normalize(d))).rgb;
}

// 由 UV 导数构建 TBN，把切线空间法线变换到世界
vec3 applyTangentNormal(vec3 N, vec3 tangentNormal, vec2 uv) {
  vec3 Q1 = dFdx(vWorldPos);
  vec3 Q2 = dFdy(vWorldPos);
  vec2 st1 = dFdx(uv);
  vec2 st2 = dFdy(uv);
  vec3 T = normalize(Q1 * st2.t - Q2 * st1.t + vec3(1e-6));
  vec3 B = normalize(-Q1 * st2.s + Q2 * st1.s + vec3(1e-6));
  mat3 TBN = mat3(T, B, N);
  return normalize(TBN * tangentNormal);
}

// Cook-Torrance 平行光 BRDF
vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float rough, float metal) {
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);
  vec3 H = normalize(V + L);
  float NdotV = max(dot(N, V), 1e-3);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);
  float a = max(rough * rough, 0.002);
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * denom * denom);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float Gv = NdotV / (NdotV * (1.0 - k) + k);
  float Gl = NdotL / (NdotL * (1.0 - k) + k);
  float G = Gv * Gl;
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);
  vec3 spec = (D * G * F) / (4.0 * NdotV * NdotL + 1e-4);
  vec3 kd = (1.0 - F) * (1.0 - metal);
  vec3 diff = kd * albedo / PI;
  return (diff + spec) * radiance * NdotL;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N; // 薄片双面（钱包折页）内侧光照正确
  vec3 V = normalize(uCamPos - vWorldPos);

  vec3 albedo;
  float rough;
  float metal;
  vec3 extraAO = vec3(1.0);

  // ---------- 皮革粒面法线扰动（所有皮革表面） ----------
  float gh = leatherHeight(vLeatherUv);
  float e = max(uGrainScale * 0.12, 0.08);
  float gx = leatherHeight(vLeatherUv + vec2(e, 0.0)) - leatherHeight(vLeatherUv - vec2(e, 0.0));
  float gy = leatherHeight(vLeatherUv + vec2(0.0, e)) - leatherHeight(vLeatherUv - vec2(0.0, e));
  float grainK = (0.6 + uGrain * 2.6) / max(uGrainScale, 0.25) * e * 6.0;
  vec3 grainTan = normalize(vec3(-gx * grainK, -gy * grainK, 1.0));
  N = applyTangentNormal(N, grainTan, vLeatherUv);

  if (uMatType == 2) {
    // 缝线 / 拉链齿等纯色实体
    albedo = uSolidColor;
    rough = uSolidRough;
    metal = uSolidMetal;
  } else {
    // 皮革基础反照率：基色 × 粒面明暗
    float grainShade = gh - 0.5;
    float pore = smoothstep(0.62, 0.95, fbm(vLeatherUv / max(uGrainScale * 0.16, 0.05) + 3.0));
    albedo = uLeatherColor * (0.82 + grainShade * (0.30 + uGrain * 0.5) - pore * 0.10 * uGrain);
    rough = clamp(0.82 - uGloss * 0.55 + (gh - 0.5) * 0.18, 0.18, 0.95);
    metal = 0.0;

    // ---------- 设计面：压纹 + 箔 ----------
    if (uMatType == 0 && uDesignEnabled == 1) {
      vec3 dn = texture(uNormalMap, vDesignUv).xyz * 2.0 - 1.0;
      // 叠加压纹法线（与粒面同帧方向，N 已做背面翻转）
      vec3 designN = applyTangentNormal(N, dn, vDesignUv);
      N = normalize(mix(N, designN, 0.92));

      float h = texture(uHeight, vDesignUv).r; // 底色 ~0.82，压入区更低
      float edgeSlope = length(dn.xy);
      // 边缘压痕阴影：斜面 + 凹处 AO
      float edgeShadow = clamp(edgeSlope * 0.55, 0.0, 0.5);
      float crevice = 1.0 - smoothstep(0.30, 0.78, h);
      float embossAO = 1.0 - edgeShadow * 0.55 - crevice * 0.22;
      extraAO = vec3(clamp(embossAO, 0.55, 1.0));

      // 箔材通道：R 金 G 银 B 镭射（通道值即覆盖率）
      vec3 fm = texture(uFoilMask, vDesignUv).rgb;
      float cGold = fm.r;
      float cSilver = fm.g;
      float cHolo = fm.b;
      float foilCov = clamp(cGold + cSilver + cHolo, 0.0, 1.0);
      if (foilCov > 0.003) {
        float sum = max(cGold + cSilver + cHolo, 1e-4);
        vec3 foilAlbedo = (uGoldColor * cGold + uSilverColor * cSilver * 1.02 + vec3(0.85, 0.72, 1.0) * cHolo) / sum;
        float foilRough = (0.16 * cGold + 0.10 * cSilver + 0.22 * cHolo) / sum;

        // 镭射薄膜干涉：随视线-法线夹角变色
        float fres = pow(1.0 - max(dot(normalize(vNormal), V), 0.0), 2.2);
        float phase = fres * 2.4 + vLeatherUv.x * 0.015 + uTime * 0.05;
        vec3 irid = 0.55 + 0.45 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
        float holoW = cHolo / sum;
        foilAlbedo = mix(foilAlbedo, irid * 1.15, holoW * (0.30 + 0.70 * fres));

        // 箔面受压纹法线影响（烫在压纹上，高光随纹路起伏）
        albedo = mix(albedo, foilAlbedo, foilCov);
        rough = mix(rough, foilRough, foilCov);
        metal = mix(metal, 1.0, foilCov);
      }
    }
  }

  // ---------- 直接光（3 盏，灯光可转） ----------
  vec3 color = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    color += evalLight(N, V, normalize(uLightDir[i]), uLightColor[i] * uLightIntensity[i], albedo, rough, metal);
  }

  // ---------- 环境光照 / 反射（高光随视角走的核心） ----------
  vec3 R = reflect(-V, N);
  vec3 envN = sampleEnv(N);
  vec3 envR = sampleEnv(R);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  float NdotV = max(dot(N, V), 1e-3);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);

  if (uMatType == 2 && metal > 0.5) {
    color += envR * albedo * 1.15; // 五金
  } else if (metal > 0.5) {
    // 金属箔：环境反射是高光主体，柔箱条带随反射向量/视角移动
    float envStrength = mix(1.25, 0.85, rough);
    color += envR * albedo * F * envStrength;
    color += envN * albedo * 0.12;
  } else {
    // 皮革：环境漫反射 + 微弱菲涅耳反射
    color += envN * albedo * 0.55 * extraAO;
    color += envR * F * (0.25 + uGloss * 0.5) * (1.0 - rough) * 1.4;
    color *= extraAO;
  }

  // 固态实体也给一点环境
  if (uMatType == 2 && metal <= 0.5) {
    color += envN * albedo * 0.4;
  }

  //  studio 微弱补光（半球）
  color += albedo * vec3(0.10, 0.09, 0.085);

  color = aces(color * 1.05);
  color = pow(color, vec3(1.0 / 2.2));
  // 轻微暗角
  float vig = smoothstep(1.25, 0.35, length(vDesignUv - 0.5) * 1.4);
  color *= mix(0.92, 1.0, vig);
  fragColor = vec4(color, 1.0);
}
`;

export const UNLIT_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=2) in vec2 aDesignUv;
uniform mat4 uProj;
uniform mat4 uView;
out vec2 vUv;
void main() {
  vUv = aDesignUv;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}
`;

export const UNLIT_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec4 uTint;
void main() {
  vec4 t = texture(uTex, vUv);
  fragColor = vec4(uTint.rgb * t.rgb, t.a * uTint.a);
}
`;
