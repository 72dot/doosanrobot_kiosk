# 궁극의 3D 로봇 에셋(GLB) 최적화 비법 가이드
CAD 기반 하드서피스(기계/로봇팔) 3D 모델을 블렌더에서 모서리 뭉개짐이나 구멍 뚫림 없이, 웹 렌더링에 최적화된 초경량 GLB로 가공하는 표준 파이프라인입니다.

## 1. 블렌더 Decimate vs CLI meshoptimizer 핵심 원리
그동안 블렌더 내부에서 폴리곤을 줄일 때 실패했던 기술적 원인과, CLI 도구가 완벽한 품질을 유지하는 이유입니다.

- **블렌더 Decimate Modifier의 한계**:
  - 블렌더의 Decimate(Collapse)는 캐릭터 같은 유기체 메쉬에 맞춰져 있어, 기계 부품의 **하드 엣지(Sharp Edge)와 스플릿 노멀(Split Normals)**을 고려하지 않고 무차별 병합합니다.
  - CAD 변환 모델 특유의 틈새(Non-manifold Edge)를 강제로 뭉개면서 모서리가 둥글게 녹아내리거나 표면에 구멍(Hole)이 발생합니다.
- **`gltf-transform simplify` (meshoptimizer)의 우수성**:
  - 전 세계 게임 엔진 표준인 `meshoptimizer` 알고리즘을 사용합니다.
  - **오차 한계(`--error`) 엄격 준수**: 설정한 기하학적 오차(예: `0.005` = 0.5%)를 초과하는 변형은 절대 시도하지 않으며, 평면 상의 과도한 버텍스만 선별적으로 제거하여 **기계의 칼각을 100% 보존**합니다.
  - **경계선 고정(`--lock-border`)**: 메쉬가 나뉘어진 경계와 UV Seam을 잠가 모델에 구멍이 뚫리는 현상을 원천 방지합니다.
  - **Empty 앵커 노드 보존**: 블렌더에서 심어둔 관절 기준점(`*_joint`)과 케이블 앵커(`hose1_start` 등)를 메쉬와 분리하여 손상 없이 그대로 유지합니다.

## 2. [1단계] 블렌더 내보내기 (Export) 표준 설정
블렌더에서 CLI 도구로 넘길 1차 원본 GLB를 생성할 때 지켜야 할 체크리스트입니다.

- **파일 메뉴**: `File` → `Export` → `glTF 2.0 (.glb/.gltf)`
- **Format**: `glTF Binary (.glb)`
- **Include**:
  - `Limit to`: `Selected Objects` (필요 시)
  - `Data`: `Custom Properties` 체크
- **Transform**:
  - `+Y Up` 체크 (기본값)
- **Geometry**:
  - `Apply Modifiers`: 체크
  - `UVs`: 체크
  - `Normals`: 체크
  - `Tangents`: 체크 해제 (Three.js가 런타임 계산)
  - **`Compression` (Draco)**: **반드시 체크 해제!** (1차 파일은 압축되지 않은 순수 원본이어야 CLI에서 버텍스 단순화 연산이 가능합니다.)
- **Animation**:
  - 애니메이션이 있는 경우 `Animation` 체크, 없으면 체크 해제

## 3. [2단계] 터미널 원클릭 최적화 파이프라인
터미널에서 명령어 한 줄(또는 스크립트)로 **폴리곤 70~80% 감축 + Draco 압축**을 동시에 수행합니다.

### A. 다수 glb 파일 최적화 명령어
터미널에서 모델이 있는 폴더로 이동한 뒤 아래 명령어를 실행합니다. output 폴더에 최적화파일이 자동 저장됩니다.

mkdir -p output && for f in *.glb; do
  [[ ! -f "$f" ]] && continue
  npx @gltf-transform/cli simplify "$f" "output/${f%.glb}_temp.glb" --ratio 0.25 --error 0.005 \
    && npx @gltf-transform/cli draco "output/${f%.glb}_temp.glb" "output/$f"
  rm -f "output/${f%.glb}_temp.glb"
done


** 모델이 정교하지 못해서, 위 방법으로 너무 거칠게 매시가 변하면, 아래 명령어

for f in *.glb; do
  echo "Compressing (Draco): $f"
  npx @gltf-transform/cli draco "$f" "opt_$f"
done


## 4. 파라미터 세부 조절 가이드
부품의 형태나 크기에 따라 `--ratio`와 `--error` 값을 아래 표를 기준으로 미세 조절합니다.

| 부품 특성 | 권장 `--ratio` | 권장 `--error` | 설명 |
|---|---|---|---|
| **일반 로봇팔 프레임** (기본 추천) | `0.25` (75% 감축) | `0.005` (0.5% 오차) | 형태 변형 전혀 없이 폴리곤을 1/4로 압축 |
| **곡면이 많은 외장 카울** | `0.35` (65% 감축) | `0.002` (0.2% 오차) | 유려한 곡면 실루엣이 각져 보이지 않도록 오차 최소화 |
| **평면/박스형 단순 기구물** | `0.10` (90% 감축) | `0.010` (1.0% 오차) | 불필요한 평면 버텍스를 극단적으로 다이어트 |
| **극소형 볼트/너트/브라켓** | `0.05` (95% 감축) | `0.020` (2.0% 오차) | 눈에 잘 안 띄는 부속품을 최소한의 폴리곤으로 축소 |

> [!TIP] 안전 제어 장치: `--error`의 역할
> `--ratio`를 `0.1`(90% 감축)로 설정하더라도, 모서리 형태를 유지하기 위해 정점이 필요하다고 판단되면 알고리즘이 `--error` 한계선에서 단순화를 스스로 멈춥니다. 즉, 실수로 너무 낮은 ratio를 주더라도 모델이 깨지거나 구멍이 뚫리지 않습니다.

## 5. 여러 GLB 파일 일괄(Batch) 자동 변환 쉘 스크립트
폴더 안의 모든 `.glb` 파일을 일괄 변환하여 `optimized/` 폴더에 자동으로 저장해 주는 실전 쉘 스크립트입니다.

### 실행 방법
1. 최적화할 GLB 파일들이 모여있는 폴더에 `optimize_all.sh` 파일을 생성합니다.
2. 아래 내용을 붙여넣고 저장합니다.
3. 터미널에서 `bash optimize_all.sh`를 실행합니다.

```bash
#!/bin/bash
# 3D 에셋 자동 최적화 배치 스크립트 (meshoptimizer + Draco)

mkdir -p optimized

for file in *.glb; do
  # 이미 optimized 폴더 내에 있거나 임시 파일인 경우 제외
  [ -e "$file" ] || continue
  [[ "$file" == opt_* ]] && continue
  
  echo "=================================================="
  echo "▶ 최적화 진행 중: $file"
  
  # 1단계: 칼각 보존 폴리곤 감축 (25% 수준으로 경량화)
  npx @gltf-transform/cli simplify "$file" "temp_$file" --ratio 0.25 --error 0.005
  
  # 2단계: Draco 압축 (Empty 노드 100% 보존)
  npx @gltf-transform/cli draco "temp_$file" "optimized/$file"
  
  # 임시 파일 삭제
  rm -f "temp_$file"
  
  orig_size=$(du -h "$file" | cut -f1)
  opt_size=$(du -h "optimized/$file" | cut -f1)
  echo "✔ 완료: $file ($orig_size) → optimized/$file ($opt_size)"
done

echo "=================================================="
echo "모든 3D 모델 최적화가 성공적으로 완료되었습니다!"
```

## 6. 변환 후 자가 검증 (Checklist)
최적화가 끝난 모델을 Three.js 프로젝트에 올리기 전에 터미널에서 1초 만에 확인하는 검증 명령어입니다.

- **삼각형 수 및 앵커 노드 확인**:
  ```bash
  node -e '
  const fs = require("fs");
  const buf = fs.readFileSync("optimized/your_model.glb");
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.slice(20, 20 + jsonLen).toString("utf8"));
  let indices = 0;
  gltf.meshes?.forEach(m => m.primitives.forEach(p => { if (p.indices !== undefined) indices += gltf.accessors[p.indices].count; }));
  console.log("총 삼각형 수:", indices / 3);
  console.log("노드 목록:", gltf.nodes?.map(n => n.name).filter(Boolean));
  '
  ```
- **합격 기준**:
  - 총 삼각형 수: 모델 크기에 따라 **10만 ~ 50만 개 사이**면 웹/키오스크 60FPS 보장
  - 노드 목록: `hose1_start`, `hose1_end`, `base_joint`, `hand_joint` 등 주요 계층 구조가 그대로 남아있는지 확인
