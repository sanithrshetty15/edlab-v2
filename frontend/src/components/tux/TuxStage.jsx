import { Component, Suspense, lazy, useCallback, useState } from "react";

const Tux3D = lazy(() => import("./Tux3D"));

function supportsWebGL() {
  if (typeof window === "undefined") return false;

  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl")),
    );
  } catch {
    return false;
  }
}

class TuxErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("[TuxStage] 3D render failed", error);
  }

  render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

export default function TuxStage({ className = "" }) {
  const [webglAvailable] = useState(supportsWebGL);
  const [renderFailed, setRenderFailed] = useState(false);
  const [modelReady, setModelReady] = useState(false);

  const handleReady = useCallback(() => setModelReady(true), []);
  const handleFailure = useCallback(() => {
    setModelReady(false);
    setRenderFailed(true);
  }, []);

  const show3D = webglAvailable && !renderFailed;

  return (
    <div className={`tux-stage ${className}`}>
      <div className="tux-stage__canvas">
        {show3D && (
          <Suspense fallback={null}>
            <TuxErrorBoundary fallback={null}>
              <Tux3D onReady={handleReady} onFailure={handleFailure} />
            </TuxErrorBoundary>
          </Suspense>
        )}

        {!modelReady && (
          <div className="tux-stage__placeholder">
            <span className="tux-stage__placeholder-dot" aria-hidden="true" />
            {show3D ? "Loading 3D Tux" : "3D view unavailable"}
          </div>
        )}
      </div>
    </div>
  );
}
