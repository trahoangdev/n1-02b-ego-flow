export function FrameNavigator({ index, count, onChange }: { index: number; count: number; onChange: (i: number) => void }) {
  if (count <= 0) return null;
  return <div className="timeline">
    <button disabled={index <= 0} onClick={() => onChange(index - 1)}>Previous</button>
    <label htmlFor="frame-slider">Frame {index} / {count - 1}</label>
    <input id="frame-slider" aria-label="Frame" type="range" min={0} max={count - 1} value={index} onChange={(event) => onChange(Number(event.target.value))} />
    <button disabled={index >= count - 1} onClick={() => onChange(index + 1)}>Next</button>
  </div>;
}
