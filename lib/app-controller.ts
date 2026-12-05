import { threeEngine, resolveCssColor } from './three-engine';
import { mediaPipeEngine } from './mediapipe-engine';
import { useViewerStore } from '../store/useViewerStore';
import { VIEWER_CONFIG } from './config';
import { GestureRecognizer } from "@mediapipe/tasks-vision";
import * as THREE from 'three';
import { handEngine } from './hand-engine';
import { assetSizeResolver } from './asset-size-resolver';

export class AppController {
    webcamRunning = false;
    lastVideoTime = -1;
    results: any = undefined;

    menuHoverLock: string | null = null;
    scrollHandLock: string | null = null;
    pinchStartTimes = { Left: 0, Right: 0 };
    isPinchReady = { Left: false, Right: false };
    pinchLockedTarget = { Left: null as any, Right: null as any };
    PINCH_HOLD_TIME = 100;
    lastSelectedTime = 0;
    lastGestureTime = performance.now();
    currentHandAlpha = 1.0;

    prevLeftPos: any = null;
    prevRightPos: any = null;
    prevRightAngle: number | null = null;
    prevHandDist: any = null;
    prevPointingPos: any = null;

    videoElement: HTMLVideoElement | null = null;
    canvasElement: HTMLCanvasElement | null = null;
    animationFrameId: number | null = null;

    hexToRgba(hex: string, alpha: number) {
        const resolved = resolveCssColor(hex, '#ffffff');
        let cleanHex = resolved.replace('#', '');
        if (cleanHex.length === 3) {
            cleanHex = cleanHex.split('').map(c => c + c).join('');
        }
        return `rgba(${parseInt(cleanHex.substring(0, 2), 16)}, ${parseInt(cleanHex.substring(2, 4), 16)}, ${parseInt(cleanHex.substring(4, 6), 16)}, ${alpha})`;
    }

    async init(videoEl: HTMLVideoElement, canvasEl: HTMLCanvasElement) {
        this.videoElement = videoEl;
        this.canvasElement = canvasEl;
        const ctx = canvasEl.getContext('2d')!;
        mediaPipeEngine.setCanvasContext(ctx);

        const store = useViewerStore.getState();
        store.clearLoadingLog();
        store.setLoadingPercent(0);
        store.setLoading(true);

        try {
            // 에셋 실제 용량에 비례한 실시간 동적 로딩 % 구간 계산
            const menuTargets = await assetSizeResolver.resolveMenuLoadingTargets();

            await this.runLoadingStep("Core Engine", menuTargets.coreTarget, (cb) => mediaPipeEngine.load(cb));
            await this.runLoadingStep("Environment", menuTargets.envTarget, (cb) => threeEngine.loadEnvAssets(cb));
            await this.runLoadingStep("Robots", menuTargets.robotsTarget, async (cb) => { await threeEngine.loadCatalogData(cb); }, () => `${threeEngine.CATALOG_DATA.length} OK`);

            store.setAppState('MENU');
            this.applyUIState();
            this.startViewer();

            await new Promise(r => setTimeout(r, 200));
            store.setErasing(true);
            await new Promise(r => setTimeout(r, 400));
            store.setLoading(false);
            setTimeout(() => { store.setErasing(false); }, 500);

            setTimeout(() => {
                threeEngine.playMenuIntroAnimation();
            }, 500);

            (window as any).viewerController = this;
        } catch (e) { console.error("Initialization Failed:", e); }
    }

    async runLoadingStep(label: string, targetGlobalPercent: number, taskPromise: (cb: (p: number) => void) => Promise<void>, customSuccessText?: () => string) {
        const store = useViewerStore.getState();
        store.addLoadingLog(label);
        await new Promise(r => setTimeout(r, 200));

        const startPercent = store.loadingPercent;
        const range = targetGlobalPercent - startPercent;
        let localIdealPercent = 0;
        let realLoadingFinished = false;

        const task = taskPromise((localPct) => { localIdealPercent = localPct; })
            .then(() => { localIdealPercent = 100; realLoadingFinished = true; })
            .catch((e) => { console.error(e); realLoadingFinished = true; });

        let currentVisual = startPercent;
        
        await new Promise<void>((resolve) => {
            const loop = () => {
                const tempTarget = startPercent + (localIdealPercent / 100) * range;
                const diff = tempTarget - currentVisual;
                
                currentVisual += diff * 0.08; 
                if (currentVisual > tempTarget) currentVisual = tempTarget;

                if (realLoadingFinished) {
                   const finalDiff = targetGlobalPercent - currentVisual;
                   currentVisual += finalDiff * 0.1;
                   
                   if (targetGlobalPercent - currentVisual < 0.5) {
                       currentVisual = targetGlobalPercent;
                       store.setLoadingPercent(currentVisual);
                       resolve();
                       return;
                   }
                }

                store.setLoadingPercent(currentVisual);
                requestAnimationFrame(loop);
            };
            requestAnimationFrame(loop);
        });

        await task;

        const msg = customSuccessText ? customSuccessText() : undefined;
        store.updateLoadingLog(label, true, msg);
        await new Promise(r => setTimeout(r, 300));
    }

    applyUIState() {
        const state = useViewerStore.getState();
        if (state.appState === 'MENU') {
            threeEngine.menuGroup.visible = true;
            if (threeEngine.menuFloor) threeEngine.menuFloor.group.visible = VIEWER_CONFIG.visuals.menu_floor?.enabled !== false;
            threeEngine.modelGroup.visible = false;
            threeEngine.targetFOV = 80;
            threeEngine.targetCamPos.set(0, 0, 0);
            if (!threeEngine.isIntroAnimating) {
                threeEngine.camera.up.set(0, 0, -1);
            }
        } else {
            threeEngine.menuGroup.visible = false;
            if (threeEngine.menuFloor) threeEngine.menuFloor.group.visible = false;
            threeEngine.modelGroup.visible = true;
            threeEngine.targetFOV = 45;
            threeEngine.targetCamPos.set(0, 0.5, 1.5);
            threeEngine.camera.up.set(0, 1, 0);
        }
    }

    async switchToMenu() {
        const state = useViewerStore.getState();
        if (state.appState === 'MENU' || threeEngine.isTransitioning) return;
        threeEngine.isTransitioning = true;
        state.clearLoadingLog();
        state.setLoadingPercent(0);
        state.setLoading(true);

        // Preloader 페이드인 대기 (완전히 덮인 후 화면 뒤 교체)
        await new Promise(resolve => setTimeout(resolve, 500));

        threeEngine.clearViewerMemory();

        threeEngine.updateMenuHoverEffect(null);
        threeEngine.resetMenuCardVisuals();

        // 메뉴 갤러리가 비어있거나 카드 개수가 다르면 새로 로드하고, 정상이면 캐시된 갤러리 즉시 재사용
        if (threeEngine.helixGroup.children.length === 0 || (threeEngine.CATALOG_DATA.length > 0 && threeEngine.helixGroup.children.length !== threeEngine.CATALOG_DATA.length)) {
            state.setLoadingPercent(0);
            await this.runLoadingStep("Robots", 100, async (cb) => { await threeEngine.loadCatalogData(cb); }, () => `${threeEngine.CATALOG_DATA.length} OK`);
        } else {
            // 이미 갤러리가 구성되어 있으므로 0% 정체 없이 즉시 100% 완료 처리
            state.addLoadingLog("Robots");
            state.setLoadingPercent(100);
            state.updateLoadingLog("Robots", true, `${threeEngine.CATALOG_DATA.length} OK`);
            await new Promise(r => setTimeout(r, 150));
        }

        state.setAppState('MENU'); this.applyUIState();

        const Y_STEP = -0.7; const THETA_STEP = 0.6;
        threeEngine.helixGroup.position.y = -(threeEngine.targetScrollIndex * Y_STEP);
        threeEngine.helixGroup.rotation.y = -(threeEngine.targetScrollIndex * THETA_STEP);

        // 이전에 선택되어 뷰어로 넘어갔던 카드 메쉬를 메뉴 갤러리의 원래 위치로 복귀
        if (threeEngine.transitionData.meshId) {
            let foundMesh = threeEngine.helixGroup.children.find(m => m.userData.id === threeEngine.transitionData.meshId);
            if (foundMesh) {
                threeEngine.transitionData.isActive = true;
                threeEngine.transitionData.mode = 'toMenu';
                threeEngine.transitionData.mesh = foundMesh;
                threeEngine.transitionData.targetLocalPos.copy(foundMesh.userData.finalPos || foundMesh.position);
                if (foundMesh.userData.finalRot) {
                    threeEngine.transitionData.targetLocalRot.copy(foundMesh.userData.finalRot);
                } else {
                    threeEngine.transitionData.targetLocalRot.copy(foundMesh.rotation);
                }
                threeEngine.transitionData.targetLocalScale.set(1, 1, 1);
                threeEngine.scene.attach(foundMesh);
                foundMesh.position.set(0, -2.5, 0);
                foundMesh.quaternion
                    .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
                    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.999));
                foundMesh.scale.set(4, 4, 4);
                foundMesh.traverse((child: any) => {
                    if (child.isMesh) {
                        const materials = Array.isArray(child.material) ? child.material : [child.material];
                        materials.forEach((m: any) => {
                            m.emissive.set(0xffffff);
                            m.emissiveIntensity = 20;
                        });
                    }
                });
                threeEngine.helixGroup.traverse((child: any) => {
                    if (child.isMesh) {
                        const materials = Array.isArray(child.material) ? child.material : [child.material];
                        materials.forEach((m: any) => {
                            m.emissive.set(0xffffff);
                            m.emissiveIntensity = 20;
                        });
                    }
                });
                threeEngine.transitionData.startWorldPos.set(0, -2.5, 0);
                threeEngine.transitionData.startWorldRot.copy(foundMesh.quaternion);
                threeEngine.transitionData.startWorldScale.set(4, 4, 4);
            }
        }

        await new Promise(r => setTimeout(r, 200));
        state.setErasing(true);
        await new Promise(r => setTimeout(r, 400));
        state.setLoading(false);
        setTimeout(() => { state.setErasing(false); }, 500);

        if (threeEngine.transitionData.isActive && threeEngine.transitionData.mode === 'toMenu') { threeEngine.animateTransitionToMenu(); }
        setTimeout(() => { threeEngine.isTransitioning = false; }, 500);
    }

    async switchToViewer(modelId: string, modelName: string) {
        const state = useViewerStore.getState();
        if (state.appState === 'VIEWER' || threeEngine.isTransitioning) return;
        threeEngine.isTransitioning = true;
        const selectedIdx = threeEngine.CATALOG_DATA.findIndex((item: any) => item.id === modelId); if (selectedIdx !== -1) { threeEngine.targetScrollIndex = selectedIdx; }
        state.clearLoadingLog();
        state.setLoadingPercent(0);
        state.setLoading(true);

        // Preloader 페이드인 대기 (완전히 덮인 후 화면 뒤 교체)
        await new Promise(resolve => setTimeout(resolve, 400));

        threeEngine.restoreTransitionCard();
        threeEngine.resetMenuCardVisuals();
        threeEngine.clearViewerMemory();
        VIEWER_CONFIG.modelFile = modelId + '.glb'; VIEWER_CONFIG.configFile = modelId + '.json'; VIEWER_CONFIG.title = modelName;
        state.setLoadingPercent(0);
        await this.runLoadingStep("Robot Parts", 100, (cb) => threeEngine.loadModelAssets(cb, VIEWER_CONFIG.modelFile));
        state.setAppState('VIEWER'); state.setTargetZoomPercent(100); threeEngine.currentZoomPercent = 100; state.setTargetPosition(0, 0); state.setTargetRotation(0, 0, 0); this.applyUIState();
        
        await new Promise(r => setTimeout(r, 200));
        state.setErasing(true);
        await new Promise(r => setTimeout(r, 400));
        state.setLoading(false);
        setTimeout(() => { state.setErasing(false); }, 500);
        
        setTimeout(() => { threeEngine.isTransitioning = false; }, 500);
    }

    startResetAndSwitchSequence() {
        const state = useViewerStore.getState();
        if (threeEngine.isResetSequenceActive || threeEngine.isTransitioning) return;

        const isModified = () => {
            if (Math.abs(state.targetPositionX) > 0.01 || Math.abs(state.targetPositionY) > 0.01) return true;
            if (Math.abs(state.targetRotationX) > 0.01 || Math.abs(state.targetRotationY) > 0.01 || Math.abs(state.targetRotationZ) > 0.01) return true;
            if (Math.abs(state.targetZoomPercent - 100) > 0.1) return true;
            for (const config of threeEngine.JOINT_CONFIG) { const currentDeg = threeEngine.logicalTargets[config.id] || 0; if (Math.abs(currentDeg) > 0.5) return true; }
            if (threeEngine.selectedMesh !== null) return true; return false;
        };

        if (isModified()) {
            threeEngine.isResetSequenceActive = true; threeEngine.resetAllJoints();
            state.setTargetZoomPercent(100); state.setTargetPosition(0, 0); state.setTargetRotation(0, 0, 0); threeEngine.applySelection(null);
            setTimeout(() => { this.switchToMenu(); threeEngine.isResetSequenceActive = false; }, 2000);
        } else { threeEngine.applySelection(null); this.switchToMenu(); }
    }

    async enableCam() {
        if (!mediaPipeEngine.isReady()) return;
        if (this.webcamRunning === true) { this.webcamRunning = false; const stream = this.videoElement?.srcObject as MediaStream; if (stream) stream.getTracks().forEach(track => track.stop()); if (this.videoElement) this.videoElement.srcObject = null; return; }
        const constraints = { video: { width: 480, height: 270 } };
        try {
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            this.videoElement!.srcObject = stream;
            this.videoElement!.addEventListener("loadeddata", () => { this.webcamRunning = true; this.predictWebcam(); });
        }
        catch (err) { console.error(err); alert("Webcam access denied."); }
    }

    async startViewer() {
        if (this.animationFrameId) { cancelAnimationFrame(this.animationFrameId); this.animationFrameId = null; }
        try { await this.enableCam(); } catch (e) { console.error("Cam Init Failed", e); }
    }

    predictWebcam() {
        if (!this.canvasElement || !this.videoElement) return;
        const canvasCtx = this.canvasElement.getContext('2d')!;
        const state = useViewerStore.getState();
        const gestureRecognizer = mediaPipeEngine.getRecognizer();
        const drawingUtils = mediaPipeEngine.getDrawingUtils();

        if (this.canvasElement.width !== window.innerWidth || this.canvasElement.height !== window.innerHeight) { this.canvasElement.width = window.innerWidth; this.canvasElement.height = window.innerHeight; }

        if (this.videoElement.readyState >= 2 && gestureRecognizer) {
            let startTimeMs = performance.now();
            if (startTimeMs <= (this as any)._lastRecMs) startTimeMs = (this as any)._lastRecMs + 1;
            (this as any)._lastRecMs = startTimeMs;

            if (this.videoElement.currentTime !== this.lastVideoTime) {
                this.lastVideoTime = this.videoElement.currentTime;
                const _warn = console.warn, _log = console.log, _err = console.error;
                console.warn = () => { }; console.log = () => { }; console.error = () => { };
                try { this.results = gestureRecognizer.recognizeForVideo(this.videoElement, startTimeMs); }
                finally { console.warn = _warn; console.log = _log; console.error = _err; }
            }
            canvasCtx.save(); canvasCtx.clearRect(0, 0, this.canvasElement.width, this.canvasElement.height);

            let detectedLeft: string = "None"; let detectedRight: string = "None"; let leftHandData: any = null; let rightHandData: any = null;
            const ACTIVE_GESTURES = ["Thumb_Up", "Thumb_Down", "Victory", "Pointing_Up", "Closed_Fist", "Open_Palm", "ILoveYou", "Pinch"];
            let isAnyHandActive = false; let pinchDetected = false; let targetMeshToSelect: any = null; let hoverMesh: any = null;
            let leftHoverHit: any = null; let leftPinchFlag = false; let rightHoverHit: any = null; let rightPinchFlag = false; let isSelectingActive = false;

            const nowSec = startTimeMs / 1000.0;

            if (this.results && this.results.landmarks && this.results.landmarks.length > 0) {
                handEngine.updateHands(this.results.landmarks, this.results.worldLandmarks || null, this.results.handedness || [], nowSec);
                for (let i = 0; i < this.results.landmarks.length; i++) {
                    let rawLandmarks = this.results.landmarks[i]; let handedness = "Unknown";
                    if (this.results.handedness && this.results.handedness[i] && this.results.handedness[i].length > 0) {
                        const rawHand = this.results.handedness[i][0].categoryName;
                        // 전면 카메라 거울상(Mirror) 반전 보정: 물리적인 사용자의 손 위치와 MediaPipe 모델 추론 결과를 일치시킴
                        handedness = rawHand === "Left" ? "Right" : (rawHand === "Right" ? "Left" : "Unknown");
                    }
                    if (handedness === "Unknown") { if (rawLandmarks[0].x > 0.5) handedness = "Left"; else handedness = "Right"; }
                    const landmarks = mediaPipeEngine.smoothers[handedness as 'Left' | 'Right'].smooth(rawLandmarks, nowSec);
                    if (!landmarks) continue;
                    let gestureName = "None";
                    if (this.results.gestures && this.results.gestures[i] && this.results.gestures[i].length > 0) gestureName = this.results.gestures[i][0].categoryName;

                    const wrist = landmarks[0]; const indexBase = landmarks[5]; const handScale = Math.sqrt(Math.pow(wrist.x - indexBase.x, 2) + Math.pow(wrist.y - indexBase.y, 2));
                    const thumbTip = landmarks[4]; const indexTip = landmarks[8]; const middleTip = landmarks[12];
                    const pinchDistance = Math.sqrt(Math.pow(thumbTip.x - indexTip.x, 2) + Math.pow(thumbTip.y - indexTip.y, 2));
                    const fingerSepDistance = Math.sqrt(Math.pow(indexTip.x - middleTip.x, 2) + Math.pow(indexTip.y - middleTip.y, 2));
                    const pinchRatio = pinchDistance / handScale; const sepRatio = fingerSepDistance / handScale;
                    if (pinchRatio < 0.2 && sepRatio > 0.25) { gestureName = "Pinch"; }
                    if (ACTIVE_GESTURES.includes(gestureName)) isAnyHandActive = true;

                    // 손목(0번)과 중지 관절(9번)의 각도(라디안) 계산 (손목 회전/Roll 감지)
                    const middleMcp = landmarks[9];
                    const handRollAngle = Math.atan2(middleMcp.x - wrist.x, -(middleMcp.y - wrist.y));

                    if (drawingUtils) {
                        const connectorColor = this.hexToRgba(VIEWER_CONFIG.visuals.mediapipe.connectors.color, 0.0);
                        const landmarkColor = this.hexToRgba(VIEWER_CONFIG.visuals.mediapipe.landmarks.color, 0.0);
                        drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { ...VIEWER_CONFIG.visuals.mediapipe.connectors, color: connectorColor, fillColor: connectorColor });
                        drawingUtils.drawLandmarks(landmarks, { ...VIEWER_CONFIG.visuals.mediapipe.landmarks, color: landmarkColor, fillColor: landmarkColor });
                    }

                    let displayGesture = gestureName.replace(/_/g, " "); const pos = { x: landmarks[9].x, y: landmarks[9].y };
                    const triggerIndices = [5, 7, 13, 15]; let isHoveringHelp = false; let isHoveringClose = false;

                    const helpRect = document.getElementById('help')?.getBoundingClientRect() || { left: 0, right: 0, top: 0, bottom: 0 };
                    const closeRect = document.getElementById('close')?.getBoundingClientRect() || { left: 0, right: 0, top: 0, bottom: 0 };

                    for (const idx of triggerIndices) {
                        const px = (1 - landmarks[idx].x) * window.innerWidth; const py = landmarks[idx].y * window.innerHeight;
                        if (px >= helpRect.left && px <= helpRect.right && py >= helpRect.top && py <= helpRect.bottom) { isHoveringHelp = true; break; }
                        else if (px >= closeRect.left && px <= closeRect.right && py >= closeRect.top && py <= closeRect.bottom) { isHoveringClose = true; break; }
                    }
                    if (gestureName === "Open_Palm" && isHoveringHelp) state.setOverlayOpen(true); else if (gestureName === "Open_Palm" && isHoveringClose) state.setOverlayOpen(false);

                    let currentHandPinchReleased = false; const midX = (landmarks[4].x + landmarks[8].x) / 2; const midY = (landmarks[4].y + landmarks[8].y) / 2; let currentHitObj: any = null;

                    if (state.appState === 'VIEWER') { currentHitObj = threeEngine.checkRaycast(midX, midY); }
                    else if (state.appState === 'MENU') { const menuHit = threeEngine.checkMenuRaycast(midX, midY); if (menuHit && menuHit.userData.isMenuItem) currentHitObj = menuHit; }

                    const h = handedness as "Left" | "Right";
                    if (gestureName === "Pinch") {
                        if (this.pinchStartTimes[h] === 0) { this.pinchStartTimes[h] = startTimeMs; }
                        else if (startTimeMs - this.pinchStartTimes[h] > this.PINCH_HOLD_TIME) { this.isPinchReady[h] = true; this.pinchLockedTarget[h] = currentHitObj; }
                    } else { if (this.isPinchReady[h]) { currentHandPinchReleased = true; } this.pinchStartTimes[h] = 0; this.isPinchReady[h] = false; }

                    if (this.isPinchReady[h]) { if (state.appState === 'VIEWER' || (state.appState === 'MENU' && this.pinchLockedTarget[h])) { isSelectingActive = true; } }

                    if (state.appState === 'VIEWER') {
                        if (currentHandPinchReleased) { pinchDetected = true; targetMeshToSelect = this.pinchLockedTarget[h] || null; this.pinchLockedTarget[h] = null; }
                    } else if (state.appState === 'MENU') {
                        if (h === "Left") { leftHoverHit = currentHitObj; if (currentHandPinchReleased) { leftHoverHit = this.pinchLockedTarget["Left"] || null; leftPinchFlag = true; this.pinchLockedTarget["Left"] = null; } }
                        else if (h === "Right") { rightHoverHit = currentHitObj; if (currentHandPinchReleased) { rightHoverHit = this.pinchLockedTarget["Right"] || null; rightPinchFlag = true; this.pinchLockedTarget["Right"] = null; } }
                    }

                    if (h === "Left") { detectedLeft = displayGesture; leftHandData = { gesture: gestureName, pos: pos, angle: handRollAngle }; }
                    else if (h === "Right") { detectedRight = displayGesture; rightHandData = { gesture: gestureName, pos: pos, angle: handRollAngle }; }
                }
            } else {
                handEngine.updateHands([], null, []);
            }

            if (state.appState === 'MENU') {
                if (this.menuHoverLock === "Left") { if (!leftHoverHit) this.menuHoverLock = rightHoverHit ? "Right" : null; } else if (this.menuHoverLock === "Right") { if (!rightHoverHit) this.menuHoverLock = leftHoverHit ? "Left" : null; } else { if (leftHoverHit) this.menuHoverLock = "Left"; else if (rightHoverHit) this.menuHoverLock = "Right"; }
                if (this.menuHoverLock === "Left") { hoverMesh = leftHoverHit; if (leftPinchFlag) { targetMeshToSelect = leftHoverHit; pinchDetected = true; } if (rightHoverHit && rightHoverHit === leftHoverHit && rightPinchFlag) { targetMeshToSelect = rightHoverHit; pinchDetected = true; } }
                else if (this.menuHoverLock === "Right") { hoverMesh = rightHoverHit; if (rightPinchFlag) { targetMeshToSelect = rightHoverHit; pinchDetected = true; } if (leftHoverHit && leftHoverHit === rightHoverHit && leftPinchFlag) { targetMeshToSelect = leftHoverHit; pinchDetected = true; } }
            }

            if (state.appState === 'MENU') { threeEngine.updateMenuHoverEffect(targetMeshToSelect || hoverMesh); } else { threeEngine.updateMenuHoverEffect(null); }

            const now = performance.now(); if (isAnyHandActive) this.lastGestureTime = now; let targetAlpha = (now - this.lastGestureTime > 3000) ? 0.2 : 1.0; this.currentHandAlpha += (targetAlpha - this.currentHandAlpha) * 0.08;

            let currentMode = "Ready";
            if (now - this.lastSelectedTime < 800) { currentMode = "SELECTED"; } else if (isSelectingActive) { currentMode = "SELECTING"; }

            const isVictoryReset = (leftHandData && rightHandData && leftHandData.gesture === "Victory" && rightHandData.gesture === "Victory");
            const isThumbReset = (leftHandData && rightHandData && leftHandData.gesture === "Thumb_Up" && rightHandData.gesture === "Thumb_Up");

            if (isVictoryReset) { currentMode = "MENU"; if (state.appState === 'VIEWER') { this.startResetAndSwitchSequence(); } }
            else if (isThumbReset) { currentMode = "RESET"; if (state.appState === 'VIEWER' && !threeEngine.isResetSequenceActive) { threeEngine.resetAllJoints(); state.setTargetZoomPercent(100); state.setTargetPosition(0, 0); state.setTargetRotation(0, 0, 0); threeEngine.applySelection(null); } }
            else if (state.appState === 'MENU') {
                if (threeEngine.isIntroAnimating) { currentMode = "INTRO"; }
                else if (pinchDetected && targetMeshToSelect && !threeEngine.isTransitioning && !threeEngine.transitionData.isActive) { this.lastSelectedTime = now; currentMode = "SELECTED"; threeEngine.startTransitionToViewer(targetMeshToSelect); }
                else if (!threeEngine.transitionData.isActive && ((leftHandData && leftHandData.gesture === "Closed_Fist") || (rightHandData && rightHandData.gesture === "Closed_Fist"))) {
                    currentMode = "SCROLL";
                    const leftFist = (leftHandData && leftHandData.gesture === "Closed_Fist"); const rightFist = (rightHandData && rightHandData.gesture === "Closed_Fist");
                    let previousLock = this.scrollHandLock;
                    if (this.scrollHandLock === "Left" && !leftFist) this.scrollHandLock = rightFist ? "Right" : null; else if (this.scrollHandLock === "Right" && !rightFist) this.scrollHandLock = leftFist ? "Left" : null; else if (!this.scrollHandLock) this.scrollHandLock = leftFist ? "Left" : (rightFist ? "Right" : null);
                    if (previousLock !== this.scrollHandLock) this.prevPointingPos = null; const activeHand = (this.scrollHandLock === "Left") ? leftHandData : rightHandData;
                    if (activeHand && this.prevPointingPos !== null) { const dx = activeHand.pos.x - this.prevPointingPos.x; const dy = activeHand.pos.y - this.prevPointingPos.y; const distSq = dx * dx + dy * dy; if (distSq < 0.03) { threeEngine.targetScrollIndex += (dx - dy) * 10.0; if (threeEngine.targetScrollIndex < 0) threeEngine.targetScrollIndex = 0; if (threeEngine.targetScrollIndex > threeEngine.CATALOG_DATA.length - 1) threeEngine.targetScrollIndex = threeEngine.CATALOG_DATA.length - 1; } }
                    if (activeHand) this.prevPointingPos = activeHand.pos;
                } else { this.scrollHandLock = null; this.prevPointingPos = null; threeEngine.targetScrollIndex = Math.round(threeEngine.targetScrollIndex); }
            }
            else if (state.appState === 'VIEWER') {
                if (pinchDetected) { threeEngine.applySelection(targetMeshToSelect); this.lastSelectedTime = now; currentMode = "SELECTED"; }
                if (leftHandData && rightHandData && leftHandData.gesture === "Closed_Fist" && rightHandData.gesture === "Closed_Fist") {
                    currentMode = "ZOOM"; const dx = leftHandData.pos.x - rightHandData.pos.x; const dy = leftHandData.pos.y - rightHandData.pos.y; const currentDist = Math.sqrt(dx * dx + dy * dy);
                    if (this.prevHandDist !== null) {
                        const delta = currentDist - this.prevHandDist;
                        let currentZ = state.targetZoomPercent; currentZ += delta * 250.0; if (currentZ < 10) currentZ = 10; if (currentZ > 300) currentZ = 300;
                        state.setTargetZoomPercent(currentZ);
                    }
                    this.prevHandDist = currentDist; this.prevLeftPos = null; this.prevRightPos = null; this.prevPointingPos = null;
                }
                else if (threeEngine.selectedMesh && ((leftHandData && leftHandData.gesture === "Pointing_Up") || (rightHandData && rightHandData.gesture === "Pointing_Up"))) {
                    currentMode = "JOINT CTRL"; const activeHand = (rightHandData && rightHandData.gesture === "Pointing_Up") ? rightHandData : leftHandData;
                    if (this.prevPointingPos !== null) { const dx = -(activeHand.pos.x - this.prevPointingPos.x); const dy = activeHand.pos.y - this.prevPointingPos.y; const deltaMove = (dx - dy) * 250.0; const jointId = threeEngine.getSelectedJointId(); if (jointId) threeEngine.controlJointWithGesture(jointId, deltaMove); }
                    this.prevPointingPos = activeHand.pos; this.prevLeftPos = null; this.prevRightPos = null; this.prevHandDist = null;
                }
                else {
                    this.prevHandDist = null; this.prevPointingPos = null;
                    if (leftHandData && leftHandData.gesture === "Closed_Fist" && (!rightHandData || rightHandData.gesture !== "Closed_Fist")) {
                        currentMode = "MOVE";
                        if (this.prevLeftPos !== null) {
                            const dX = leftHandData.pos.x - this.prevLeftPos.x; const dY = leftHandData.pos.y - this.prevLeftPos.y;
                            state.setTargetPosition(state.targetPositionX - dX * 2.0, state.targetPositionY - dY * 2.0);
                        }
                        this.prevLeftPos = leftHandData.pos;
                    } else { this.prevLeftPos = null; }

                    if (rightHandData && rightHandData.gesture === "Closed_Fist" && (!leftHandData || leftHandData.gesture !== "Closed_Fist")) {
                        currentMode = "ROTATE";
                        if (this.prevRightPos !== null && this.prevRightAngle !== null && rightHandData.angle !== undefined) {
                            const dX = rightHandData.pos.x - this.prevRightPos.x;
                            const dY = rightHandData.pos.y - this.prevRightPos.y;
                            let dAngle = rightHandData.angle - this.prevRightAngle;
                            if (dAngle > Math.PI) dAngle -= Math.PI * 2;
                            if (dAngle < -Math.PI) dAngle += Math.PI * 2;

                            state.setTargetRotation(
                                state.targetRotationX + dY * 2.5,
                                state.targetRotationY - dX * 2.5,
                                state.targetRotationZ + dAngle * 1.5
                            );
                        }
                        this.prevRightPos = rightHandData.pos;
                        this.prevRightAngle = rightHandData.angle ?? null;
                    } else {
                        this.prevRightPos = null;
                        this.prevRightAngle = null;
                    }
                }
            }

            state.setGestureStrings(detectedLeft, detectedRight, currentMode);
            canvasCtx.restore();
        }
        if (this.webcamRunning === true) this.animationFrameId = window.requestAnimationFrame(this.predictWebcam.bind(this));
    }
}

export const appController = new AppController();
