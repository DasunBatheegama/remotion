import { AbsoluteFill, CalculateMetadataFunction, Composition, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export type Scene = {
  heading?: string;
  text?: string;
  equation?: string; // plain text for now; KaTeX rendering is a later phase
  seconds?: number;
};

export type PromptVideoProps = {
  title: string;
  scenes: Scene[];
};

const FPS = 30;
const DEFAULT_SCENE_SECONDS = 5;
const INTRO_SECONDS = 2;

const sceneFrames = (s: Scene) => Math.round((s.seconds ?? DEFAULT_SCENE_SECONDS) * FPS);

const calculateMetadata: CalculateMetadataFunction<PromptVideoProps> = ({ props }) => {
  const total = INTRO_SECONDS * FPS + props.scenes.reduce((sum, s) => sum + sceneFrames(s), 0);
  return { durationInFrames: Math.max(total, FPS) };
};

const Fade: React.FC<{ children: React.ReactNode; duration: number }> = ({ children, duration }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 } });
  const exit = interpolate(frame, [duration - 10, duration], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: enter * exit, transform: `translateY(${(1 - enter) * 40}px)`, justifyContent: "center", alignItems: "center", padding: 80, textAlign: "center" }}>
      {children}
    </AbsoluteFill>
  );
};

const SceneView: React.FC<{ scene: Scene; duration: number }> = ({ scene, duration }) => (
  <Fade duration={duration}>
    {scene.heading && <h2 style={{ fontSize: 64, color: "#93c5fd", margin: 0 }}>{scene.heading}</h2>}
    {scene.text && <p style={{ fontSize: 44, lineHeight: 1.4, maxWidth: 1400, margin: "24px 0" }}>{scene.text}</p>}
    {scene.equation && (
      <div style={{ fontSize: 72, fontFamily: "Cambria Math, Georgia, serif", background: "#1e293b", padding: "24px 48px", borderRadius: 16 }}>
        {scene.equation}
      </div>
    )}
  </Fade>
);

export const PromptVideo: React.FC<PromptVideoProps> = ({ title, scenes }) => {
  let start = INTRO_SECONDS * FPS;
  return (
    <AbsoluteFill style={{ background: "linear-gradient(135deg,#0f172a,#1e3a8a)", color: "white", fontFamily: "Inter, Arial, sans-serif" }}>
      <Sequence durationInFrames={INTRO_SECONDS * FPS}>
        <Fade duration={INTRO_SECONDS * FPS}>
          <h1 style={{ fontSize: 96, margin: 0 }}>{title}</h1>
        </Fade>
      </Sequence>
      {scenes.map((scene, i) => {
        const d = sceneFrames(scene);
        const from = start;
        start += d;
        return (
          <Sequence key={i} from={from} durationInFrames={d}>
            <SceneView scene={scene} duration={d} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

export const MyComposition = () => (
  <Composition
    id="PromptVideo"
    component={PromptVideo}
    durationInFrames={FPS * 10}
    fps={FPS}
    width={1920}
    height={1080}
    defaultProps={{
      title: "Solving Quadratic Equations",
      scenes: [
        { heading: "Step 1", text: "Write the equation in standard form", equation: "ax² + bx + c = 0" },
        { heading: "Step 2", text: "Apply the quadratic formula", equation: "x = (−b ± √(b² − 4ac)) / 2a" },
      ],
    } satisfies PromptVideoProps}
    calculateMetadata={calculateMetadata}
  />
);
