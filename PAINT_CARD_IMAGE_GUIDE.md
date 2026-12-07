# 메뉴모드 유리판 이미지(`paintCardImage`) 수정 내역
메뉴모드 3D 유리판 카드에 렌더링되는 썸네일 이미지가 여백 없이 512×512 전체 영역에 꽉 차고, 둥근 모서리에 맞춰 깔끔하게 클리핑되도록 수정한 내역입니다.

## 수정 위치
- 파일: `lib/three-engine.ts` (`buildMenuGallery` 메서드 내부 `paintCardImage` 함수, 3141~3147줄)

## 변경 전/후 비교
### 변경 전
- `imgPadding = 40`이 적용되어 상하좌우 40px 여백 안쪽(`432×432`)에만 이미지가 그려짐.
- `baseCtx.stroke()`가 `drawImage`보다 먼저 호출되어 이미지가 꽉 찰 경우 외곽 테두리가 가려지는 구조.
- `clip()` 처리가 없어 여백을 제거할 경우 모서리 바깥까지 이미지가 그려질 수 있음.
```ts
const cornerRadius = 20; baseCtx.clearRect(0, 0, 512, 512); baseCtx.fillStyle = "rgba(255, 255, 255, 0.08)"; baseCtx.beginPath(); baseCtx.roundRect(0, 0, 512, 512, cornerRadius); baseCtx.fill();
baseCtx.lineWidth = 4; baseCtx.strokeStyle = "rgba(255, 255, 255, 0.1)"; baseCtx.stroke();
const imgPadding = 40; baseCtx.drawImage(img, imgPadding, imgPadding, 512 - imgPadding * 2, 512 - imgPadding * 2);
```

### 변경 후
- `baseCtx.save(); baseCtx.clip();`을 적용하여 `cornerRadius = 20`의 둥근 모서리 영역 안쪽에만 이미지가 그려지도록 클리핑 처리.
- `baseCtx.drawImage(img, 0, 0, 512, 512);`로 여백 없이 512×512 전체 영역에 이미지를 채움.
- `baseCtx.restore();` 이후에 `baseCtx.stroke()`를 호출하여 유리판 외곽 테두리가 이미지 위에 깔끔하게 유지되도록 순서 조정.
```ts
const cornerRadius = 20; baseCtx.clearRect(0, 0, 512, 512); baseCtx.fillStyle = "rgba(255, 255, 255, 0.08)"; baseCtx.beginPath(); baseCtx.roundRect(0, 0, 512, 512, cornerRadius); baseCtx.fill();
baseCtx.save(); baseCtx.clip();
baseCtx.drawImage(img, 0, 0, 512, 512);
baseCtx.restore();
baseCtx.lineWidth = 4; baseCtx.strokeStyle = "rgba(255, 255, 255, 0.1)"; baseCtx.stroke();
```
