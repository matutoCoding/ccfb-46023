/**
 * WebGL2 (GLSL ES 3.00) 着色器。
 * 一个主 PBR 程序渲染皮革/箔/缝线/金属件：
 *  - 皮革：程序化 albedo+normal+roughness，mm 坐标平铺，折弯时 UV 不变 → 纹理跟随
 *  - 箔：金属度 1 + GGX 直接光高光 + equirect 环境反射（反射向量随视角变化 → 高光跟视角走）
 *  - 镭射箔：菲涅尔驱动的彩虹干涉 + 衍射条纹
 *  - 压纹：设计法线与皮纹法线 Whiteout 混合，高度场顶点微位移，AO 压暗压痕边缘
 */

export const MAIN_VS = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec3 aNormal;
in vec2 aFlatUV;    // 展开平面 mm 坐标 (x, -y)
in vec2 aDesignUV;  // 装饰面板 uv (u=px/W, v=1-py/H)
uniform mat4 uViewProj;
uniform float uUseDesign;
uniform sampler2D uHeightMap;
uniform float uHeightDisplaceMm;
out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vFlatUV;
out vec2 vDesignUV;
out float vHeight;
void main() {
  vec3 pos = aPosition;
  float h = 0.0;
  if (uUseDesign > 0.5) {
    h = texture(uHeightMap, aDesignUV).r;
    pos += normalize(aNormal) * (h * uHeightDisplaceMm);
  }
  vHeight = h;
  vWorldPos = pos;
  vNormal = aNormal;
  vFlatUV = aFlatUV;
  vDesignUV = aDesignUV;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const MAIN_FS = `#version 300 es
precision highp float;
precision highp sampler2D;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vFlatUV;
in vec2 vDesignUV;
in float vHeight;
out vec4 fragColor;

uniform vec3 uCamPos;
uniform sampler2D uLeatherAlbedo;
uniform sampler2D uLeatherNormal;
uniform sampler2D uLeatherRough;
uniform sampler2D uHeightMap;
uniform sampler2D uNormalAo;
uniform sampler2D uFoilMap;
uniform sampler2D uEnv;
uniform float uLeatherTileMm;
uniform float uUseLeatherMaps;  // 0=纯色件(缝线/五金) 1=皮革
uniform float uMatKind;         // 0=皮革PBR 1=缝线(哑光棉线) 2=金属五金
uniform vec3 uTint;             // 纯色件颜色 / 皮革染色
uniform float uRoughnessOverride;
uniform float uUseDesign;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform float uKeyIntensity;
uniform vec3 uFillDir;
uniform vec3 uFillColor;
uniform float uFillIntensity;
uniform vec3 uRimDir;
uniform vec3 uRimColor;
uniform float uRimIntensity;
uniform float uEnvIntensity;
uniform float uTime;
uniform vec4 uClipRect;   // (wMm, hMm, radiusMm, enabled) 裁片圆角裁剪

const float PI = 3.14159265359;

vec3 srgbToLinear(vec3 c) {
  return pow(c, vec3(2.2));
}
vec3 aces(vec3 x) {
  float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec2 equirectUV(vec3 d) {
  float u = atan(d.z, d.x) / (2.0 * PI) + 0.5;
  float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
  return vec2(u, v);
}
float D_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-7);
}
float G_Smith(float NoV, float NoL, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  float gv = NoV / (NoV * (1.0 - k) + k);
  float gl = NoL / (NoL * (1.0 - k) + k);
  return gv * gl;
}
vec3 F_Schlick(vec3 F0, float VoH) {
  return F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
}

// 由位置/uv 导数构造切线基（uv 轴对齐材料参数方向，折弯后自动跟随）
void tangentFrame(vec3 N, vec3 p, vec2 uv, out vec3 T, out vec3 B) {
  vec3 dp1 = dFdx(p);
  vec3 dp2 = dFdy(p);
  vec2 du1 = dFdx(uv);
  vec2 du2 = dFdy(uv);
  T = normalize(dp1 * du2.y - dp2 * du1.y + vec3(1e-6));
  T = normalize(T - N * dot(T, N));
  B = cross(N, T);
}

void main() {
  vec3 N0 = normalize(vNormal);
  if (!gl_FrontFacing) N0 = -N0; // 双面渲染（薄皮/提手内侧）

  // 裁片圆角裁剪（材料坐标 px,py 左上原点；vFlatUV=(px,-py)）
  if (uClipRect.w > 0.5) {
    vec2 p = vec2(vFlatUV.x, -vFlatUV.y);
    vec2 halfSize = uClipRect.xy * 0.5;
    float r = uClipRect.z;
    vec2 q = abs(p - halfSize) - (halfSize - vec2(r));
    float sdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    if (sdf > 0.0) discard;
  }

  vec3 V = normalize(uCamPos - vWorldPos);
  float NoV = max(dot(N0, V), 1e-4);

  vec3 T, B;
  tangentFrame(N0, vWorldPos, vFlatUV, T, B);

  // ---------- 材质参数 ----------
  vec3 albedo;
  float roughness;
  float metallic = 0.0;
  float ao = 1.0;
  vec3 foilColor = vec3(0.0);
  float foilMask = 0.0;

  if (uMatKind > 1.5) {
    // 金属五金（拉链头/齿）
    albedo = srgbToLinear(uTint);
    roughness = uRoughnessOverride > 0.0 ? uRoughnessOverride : 0.22;
    metallic = 1.0;
  } else if (uMatKind > 0.5) {
    // 棉线缝线
    albedo = srgbToLinear(uTint);
    roughness = 0.92;
    metallic = 0.0;
  } else {
    // 皮革
    vec2 leatherUV = vFlatUV / max(uLeatherTileMm, 0.1);
    vec3 texAlb = texture(uLeatherAlbedo, leatherUV).rgb; // 已设 SRGB 内部格式 → 线性
    albedo = texAlb * srgbToLinear(uTint);
    float roughTex = texture(uLeatherRough, leatherUV).r;
    roughness = clamp(roughTex * 0.85 + 0.08, 0.28, 0.95);
    if (uRoughnessOverride > 0.0) roughness = uRoughnessOverride;

    vec3 nL = texture(uLeatherNormal, leatherUV).rgb * 2.0 - 1.0;
    vec3 N = normalize(T * nL.x + B * nL.y + N0 * nL.z);

    if (uUseDesign > 0.5) {
      vec4 na = texture(uNormalAo, vDesignUV);
      vec3 nD = na.rgb * 2.0 - 1.0;
      ao = na.a;
      // Whiteout 法线混合：皮纹 + 压纹
      vec3 tanN = normalize(vec3(nL.x + nD.x * 1.15, nL.y + nD.y * 1.15, nL.z * nD.z));
      N = normalize(T * tanN.x + B * tanN.y + N0 * tanN.z);

      vec4 foil = texture(uFoilMap, vDesignUV);
      float wg = foil.r, ws = foil.g, wh = foil.b;
      foilMask = clamp(wg + ws + wh, 0.0, 1.0);

      // 箔的线性 F0（物理金属反射率）
      vec3 goldF0 = vec3(1.00, 0.766, 0.336);
      vec3 silverF0 = vec3(0.95, 0.96, 0.98);
      // 镭射：菲涅尔 + 视角相位彩虹 + 衍射条纹
      float fres = pow(1.0 - max(dot(N, V), 0.0), 2.0);
      float phase = fres * 2.4 + vDesignUV.x * 1.6 + vDesignUV.y * 0.9 + uTime * 0.04;
      vec3 irid = 0.5 + 0.5 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
      float stripes = 0.5 + 0.5 * sin(vDesignUV.x * 260.0 + vDesignUV.y * 70.0 + fres * 22.0);
      irid = mix(irid, irid * (0.55 + 0.45 * stripes), 0.3);
      vec3 holoF0 = mix(vec3(0.82, 0.85, 0.95), irid, 0.9);

      foilColor = wg * goldF0 + ws * silverF0 + wh * holoF0;
      float foilRough = wg * 0.15 + ws * 0.08 + wh * 0.2;
      roughness = mix(roughness, foilRough, foilMask);
      metallic = foilMask;
      albedo = mix(albedo, foilColor, foilMask);
      ao = mix(1.0, ao, uUseDesign); // 压痕 AO 只作用于设计面
    }
    N0 = N;
    NoV = max(dot(N0, V), 1e-4);
  }

  vec3 F0 = mix(vec3(0.04), albedo, metallic);
  // 皮革上的箔：F0 用箔色；金属件 albedo 即 F0
  if (uMatKind < 0.5 && uUseDesign > 0.5 && foilMask > 0.0) {
    F0 = mix(vec3(0.04), foilColor, foilMask);
  }

  vec3 color = vec3(0.0);

  // ---------- 直接光（GGX Cook-Torrance） ----------
  vec3 lights[3];
  vec3 lightCols[3];
  float lightInts[3];
  lights[0] = normalize(uKeyDir); lightCols[0] = uKeyColor; lightInts[0] = uKeyIntensity;
  lights[1] = normalize(uFillDir); lightCols[1] = uFillColor; lightInts[1] = uFillIntensity;
  lights[2] = normalize(uRimDir); lightCols[2] = uRimColor; lightInts[2] = uRimIntensity;

  for (int i = 0; i < 3; i++) {
    vec3 L = lights[i];
    vec3 H = normalize(L + V);
    float NoL = max(dot(N0, L), 0.0);
    float NoH = max(dot(N0, H), 0.0);
    float VoH = max(dot(V, H), 0.0);
    if (NoL <= 0.0) continue;
    float a = max(roughness * roughness, 0.002);
    float D = D_GGX(NoH, a);
    float G = G_Smith(NoV, NoL, roughness);
    vec3 F = F_Schlick(F0, VoH);
    vec3 spec = (D * G * F) / max(4.0 * NoV * NoL, 1e-4);
    vec3 diff = (vec3(1.0) - F) * (1.0 - metallic) * albedo / PI;
    color += (diff + spec) * lightCols[i] * lightInts[i] * NoL;
  }

  // ---------- 环境 IBL（箔反射高光随视角移动的关键） ----------
  vec3 R = reflect(-V, N0);
  vec2 envUV = equirectUV(R);
  float lod = clamp(roughness * 7.0, 0.0, 9.0);
  vec3 envSpec = textureLod(uEnv, envUV, lod).rgb;
  vec3 Fenv = F_Schlick(F0, NoV);
  color += envSpec * Fenv * uEnvIntensity * ao;

  // 漫反射环境（皮革）：高 lod 模糊采样
  vec3 envDiff = textureLod(uEnv, equirectUV(N0), 8.0).rgb;
  color += envDiff * albedo * (1.0 - metallic) * 0.55 * ao * uEnvIntensity;
  // 半球环境光
  vec3 hemi = mix(vec3(0.10, 0.085, 0.07), vec3(0.30, 0.28, 0.25), N0.y * 0.5 + 0.5);
  color += hemi * albedo * (1.0 - metallic) * 0.5 * ao;

  // 压纹边缘 AO 对整体的轻微压暗
  color *= mix(1.0, ao, 0.35 * (uMatKind < 0.5 ? 1.0 : 0.0));

  // ---------- 色调映射 + gamma ----------
  color = aces(color * 1.05);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
`;

/** 简单无光照纹理程序（地面 / 接触阴影） */
export const TEX_VS = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec2 aUV;
uniform mat4 uViewProj;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = uViewProj * vec4(aPosition, 1.0);
}
`;

export const TEX_FS = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec4 uTint;
void main() {
  vec4 t = texture(uTex, vUV);
  fragColor = vec4(t.rgb * uTint.rgb, t.a * uTint.a);
}
`;
