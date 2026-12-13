
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Sun,
  Volume2,
  Hand,
  Activity,
  Power,
  RefreshCw,
  Monitor,
  Settings2
} from "lucide-react";

import {
  FilesetResolver,
  HandLandmarker
} from "@mediapipe/tasks-vision";

import "./App.css";

const API = "http://127.0.0.1:5000/api";

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";

const MOVEMENT_THRESHOLD = 0.035;
const COOLDOWN = 350;

function App() {
  const videoRef = useRef(null);
  const landmarkerRef = useRef(null);
  const streamRef = useRef(null);
  const animationRef = useRef(null);
  const enabledref = useRef(true);
  const lastVideoTimeRef = useRef(-1);
  const handPositionsRef = useRef({});
  const cooldownRef = useRef({});

  const [cameraActive, setCameraActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const [brightness, setBrightness] = useState(0);
  const [volume, setVolume] = useState(0);

  const [detectedHands, setDetectedHands] = useState([]);
  const [lastGesture, setLastGesture] = useState("Waiting for gesture");
  const [message, setMessage] = useState("System ready");

  const [error, setError] = useState("");

  // Get actual Windows brightness and volume
  const fetchStatus = async () => {
    try {
      const response = await fetch(`${API}/status`);

      if (!response.ok) {
        throw new Error("Backend unavailable");
      }

      const data = await response.json();

      if (data.brightness !== null) {
        setBrightness(data.brightness);
      }

      if (data.volume !== null) {
        setVolume(data.volume);
      }

    } catch {
      setMessage("Python backend is not connected");
    }
  };

  // Send gesture command to Python
  const sendCommand = async (device, direction) => {
    try {
      const response = await fetch(`${API}/control`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          device,
          direction
        })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Control failed");
      }

      if (device === "brightness") {
        setBrightness(data.brightness);
      } else {
        setVolume(data.volume);
      }

      setLastGesture(
        `${device === "brightness" ? "Brightness" : "Volume"} ${direction === "up" ? "increased" : "decreased"}`
      );

      setMessage("Control updated successfully");

    } catch (err) {
      setMessage(err.message);
    }
  };

  // Check whether index finger is extended
  // and other three fingers are curled.
  const isIndexOnly = (landmarks) => {
    const indexExtended =
      landmarks[8].y < landmarks[6].y;

    const middleCurled =
      landmarks[12].y > landmarks[10].y;

    const ringCurled =
      landmarks[16].y > landmarks[14].y;

    const pinkyCurled =
      landmarks[20].y > landmarks[18].y;

    return (
      indexExtended &&
      middleCurled &&
      ringCurled &&
      pinkyCurled
    );
  };

  // Identify and track the user's hand movement
  const processHands = (results) => {
    const hands = results.landmarks || [];
    const handedness = results.handedness || [];

    const currentHands = [];

    hands.forEach((landmarks, index) => {
      const label =
        handedness[index]?.[0]?.categoryName;

      if (!label) return;

      /*
        MediaPipe handedness assumes mirrored selfie
        input. We process the original camera frame,
        so swap the label to obtain anatomical sides.
        If your webcam labels appear reversed, switch
        this mapping.
      */
      const actualHand =
        label === "Left" ? "Right" : "Left";

      const fingerY = landmarks[8].y;

      currentHands.push(actualHand);

      if (!enabledref.current) return;

      // Only track an isolated index finger
      if (!isIndexOnly(landmarks)) {
        handPositionsRef.current[actualHand] = fingerY;
        return;
      }

      const previousY =
        handPositionsRef.current[actualHand];

      // Save first position as the baseline
      if (previousY === undefined) {
        handPositionsRef.current[actualHand] = fingerY;
        return;
      }

      const movement = previousY - fingerY;

      const now = Date.now();

      const lastAction =
        cooldownRef.current[actualHand] || 0;

      if (now - lastAction < COOLDOWN) {
        return;
      }

      if (Math.abs(movement) >= MOVEMENT_THRESHOLD) {

        let device;

        if (actualHand === "Right") {
          device = "brightness";
        } else {
          device = "volume";
        }

        const direction =
          movement > 0 ? "up" : "down";

        cooldownRef.current[actualHand] = now;

        // Rebase after each detected movement
        handPositionsRef.current[actualHand] = fingerY;

        sendCommand(device, direction);
      }
    });

    // Remove baselines for hands that disappeared
    Object.keys(handPositionsRef.current).forEach((hand) => {
      if (!currentHands.includes(hand)) {
        delete handPositionsRef.current[hand];
      }
    });

    setDetectedHands(currentHands);
  };

  // Webcam and MediaPipe initialization
  const startCamera = async () => {
    try {
      setLoading(true);
      setError("");

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: 1280,
          height: 720,
          facingMode: "user"
        },
        audio: false
      });

      streamRef.current = stream;

      const video = videoRef.current;

      video.srcObject = stream;

      await new Promise((resolve) => {
        video.onloadedmetadata = resolve;
      });

      await video.play();

      const vision = await FilesetResolver.forVisionTasks(
        WASM_URL
      );

      const landmarker = await HandLandmarker.createFromOptions(
        vision,
        {
          baseOptions: {
            modelAssetPath: MODEL_URL,
            delegate: "CPU"
          },

          runningMode: "VIDEO",
          numHands: 2,

          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6,
          minTrackingConfidence: 0.6
        }
      );

      landmarkerRef.current = landmarker;

      setCameraActive(true);
      setMessage("Hand tracking active");

      detectFrame();

    } catch (err) {
      console.error(err);

      setError(
        "Unable to start camera or load MediaPipe. Check camera permission and internet connection."
      );

      stopCamera();

    } finally {
      setLoading(false);
    }
  };

  // Real-time detection loop
  const detectFrame = () => {
    const video = videoRef.current;
    const landmarker = landmarkerRef.current;

    if (!video || !landmarker) return;

    if (
      video.readyState >= 2 &&
      video.currentTime !== lastVideoTimeRef.current
    ) {
      const results = landmarker.detectForVideo(
        video,
        performance.now()
      );

      processHands(results);

      lastVideoTimeRef.current = video.currentTime;
    }

    animationRef.current =
      requestAnimationFrame(detectFrame);
  };

  // Stop camera and tracking
  const stopCamera = () => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.stop();
      });

      streamRef.current = null;
    }

    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    handPositionsRef.current = {};
    cooldownRef.current = {};

    setCameraActive(false);
    setDetectedHands([]);
    setMessage("Camera stopped");
  };

  useEffect(() => {
    fetchStatus();

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }

      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });

      landmarkerRef.current?.close();
    };
  }, []);

  const ProgressBar = ({ value, color }) => (
    <div className="progress-track">
      <div
        className="progress-fill"
        style={{
          width: `${value ?? 0}%`,
          background: color
        }}
      />
    </div>
  );

  return (
    <div className="app">

      {/* Sidebar */}
      <aside className="sidebar">

        <div className="brand">
          <div className="brand-icon">
            <Hand size={25} />
          </div>

          <div>
            <h2>GestureX</h2>
            <span>PC Controller</span>
          </div>
        </div>

        <div className="sidebar-label">
          MAIN MENU
        </div>

        <div className="nav-item active">
          <Monitor size={19} />
          Dashboard
        </div>

        <div className="nav-item">
          <Activity size={19} />
          Hand Tracking
        </div>

        <div className="nav-item">
          <Settings2 size={19} />
          Settings
        </div>

        <div className="sidebar-bottom">
          <div className="connection-dot" />

          <span>
            Local Windows Controller
          </span>
        </div>

      </aside>

      {/* Main */}
      <main className="main-content">

        <header className="topbar">

          <div>
            <h1>Hand Gesture Controller</h1>

            <p>
              Control your PC using natural hand movements.
            </p>
          </div>

          <div className="system-status">
            <span className="status-dot" />
            Windows Connected
          </div>

        </header>

        {/* Welcome */}
        <section className="welcome-card">

          <div>
            <span className="eyebrow">
              AI POWERED CONTROL
            </span>

            <h2>
              Control your PC
              <br />
              with your hands.
            </h2>

            <p>
              Raise or lower your fingers to adjust
              brightness and volume in real time.
            </p>

            <button
              className="primary-button"
              onClick={cameraActive ? stopCamera : startCamera}
              disabled={loading}
            >
              {loading ? (
                <RefreshCw size={18} className="spin" />
              ) : cameraActive ? (
                <CameraOff size={18} />
              ) : (
                <Camera size={18} />
              )}

              {loading
                ? "Initializing..."
                : cameraActive
                  ? "Stop Camera"
                  : "Start Camera"}
            </button>
          </div>

          <div className="welcome-visual">
            <Hand size={115} strokeWidth={1.1} />
            <span>AI HAND TRACKING</span>
          </div>

        </section>

        {error && (
          <div className="error-message">
            {error}
          </div>
        )}

        {/* Stats */}
        <section className="stats-grid">

          <div className="stat-card">

            <div className="stat-top">
              <span>Screen Brightness</span>
              <Sun size={22} color="#f5b942" />
            </div>

            <h2>{brightness ?? "--"}%</h2>

            <ProgressBar
              value={brightness}
              color="#f5b942"
            />

            <small>Controlled by RIGHT hand</small>

          </div>

          <div className="stat-card">

            <div className="stat-top">
              <span>System Volume</span>
              <Volume2 size={22} color="#8b82ff" />
            </div>

            <h2>{volume ?? "--"}%</h2>

            <ProgressBar
              value={volume}
              color="#8b82ff"
            />

            <small>Controlled by LEFT hand</small>

          </div>

        </section>

        {/* Webcam and controls */}
        <section className="content-grid">

          <div className="camera-card">

            <div className="section-heading">
              <div>
                <h3>Live Hand Detection</h3>
                <p>Webcam tracking window</p>
              </div>

              <span className={
                cameraActive ? "live-badge" : "offline-badge"
              }>
                {cameraActive ? "LIVE" : "OFFLINE"}
              </span>
            </div>

            <div className="camera-window">

              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={cameraActive ? "video-active" : "hidden-video"}
                style={{ transform: "scaleX(-1)" }}
              />

              {!cameraActive && (
                <div className="camera-placeholder">
                  <Camera size={55} />
                  <h3>Camera is not active</h3>
                  <p>Click Start Camera to begin tracking.</p>
                </div>
              )}

            </div>

            <div className="camera-footer">
              <span>
                <span className="status-dot" />
                {message}
              </span>

              <span>
                Hands: {detectedHands.length}/2
              </span>
            </div>

          </div>

          <div className="gesture-card">

            <h3>Gesture Configuration</h3>
            <p>Available hand controls</p>

            <div className="gesture-item">

              <div className="gesture-icon brightness-icon">
                <Sun size={23} />
              </div>

              <div>
                <strong>Right Hand</strong>
                <span>Index finger ↑ Brightness +</span>
                <span>Index finger ↓ Brightness -</span>
              </div>

            </div>

            <div className="gesture-item">

              <div className="gesture-icon volume-icon">
                <Volume2 size={23} />
              </div>

              <div>
                <strong>Left Hand</strong>
                <span>Index finger ↑ Volume +</span>
                <span>Index finger ↓ Volume -</span>
              </div>

            </div>

            <div className="control-toggle">

              <div>
                <strong>Gesture Control</strong>
                <span>Enable or disable commands</span>
              </div>

              <button
                className={`toggle ${enabledref.current ? "on" : ""}`}
                onClick={() => {
                const next = !enabledref.current;

                enabledref.current = next;
                setEnabled(next);

                 handPositionsRef.current = {};
                }}
                aria-label="Toggle gesture control"
              >
                <span />
              </button>

            </div>

          </div>

        </section>

        {/* Last activity */}
        <section className="activity-card">

          <div className="section-heading">
            <div>
              <h3>Current Activity</h3>
              <p>Latest recognized gesture</p>
            </div>

            <Activity size={21} />
          </div>

          <div className="activity-content">

            <div className="activity-icon">
              <Power size={24} />
            </div>

            <div>
              <strong>{lastGesture}</strong>
              <span>{message}</span>
            </div>

          </div>

        </section>

        <footer>
          GestureX • AI Powered PC Control System
        </footer>

      </main>

    </div>
  );
}

export default App;
