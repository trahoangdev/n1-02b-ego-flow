const $ = (id) => document.getElementById(id);
const names = {
  A: "LiDAR · Linear + Euler",
  B: "Global · Linear + Euler",
  C: "Global · Linear + SLERP",
  D: "Global · Hermite + SLERP",
};
const fmt = (x, n = 2) => x.toFixed(n).replace(".", ","),
  pct = (x) => fmt(x * 100, 1) + "%";
let frame = 6,
  mode = "D",
  data;
function select(i) {
  frame = i;
  render();
}
function render() {
  const plan = $("plan").value,
    runs = data[plan],
    rows = runs[mode];
  const key = (i) => "gt-qc-v1-0916-" + plan + mode + "-" + i;
  const state = (i) => localStorage.getItem(key(i));
  $("methods").replaceChildren();
  for (const [k, run] of Object.entries(runs)) {
    const valid = run.filter((r) => r.iou != null);
    const avg = (field) =>
      valid.reduce((x, r) => x + r[field], 0) / valid.length;
    $("sample").textContent =
      valid.length + " frame nội suy · " + (41 - valid.length) + " mốc";
    const b = document.createElement("button");
    b.className = mode === k ? "active" : "";
    b.innerHTML =
      k +
      "　" +
      names[k] +
      "<strong>" +
      pct(avg("iou")) +
      "</strong><small>Lệch tâm " +
      fmt(avg("error")) +
      " m · " +
      fmt(avg("angle"), 1) +
      "°</small>";
    b.onclick = () => {
      mode = k;
      render();
    };
    $("methods").append(b);
  }
  $("chart").replaceChildren();
  $("queue").replaceChildren();
  let unread = 0,
    total = 0;
  rows.forEach((r, i) => {
    const b = document.createElement("button");
    b.className = (i === frame ? "active " : "") + (r.warning ? "warn" : "");
    b.title =
      "F" +
      i +
      " · " +
      (r.iou == null ? "Keyframe" : pct(r.iou)) +
      " · " +
      r.points +
      " điểm";
    b.setAttribute("aria-label", b.title);
    b.innerHTML =
      (r.iou == null ? "◆" : '<i style="height:' + r.iou * 82 + '%"></i>') + i;
    b.onclick = () => select(i);
    $("chart").append(b);
    if (!r.warning) return;
    total++;
    if (!state(i)) unread++;
    const w = document.createElement("button");
    w.textContent =
      "F" + i + " · " + r.points + " điểm" + (state(i) ? " ✓" : "");
    w.className = state(i) ? "" : "warn";
    w.onclick = () => {
      select(i);
      $("detail").scrollIntoView({ block: "nearest" });
    };
    $("queue").append(w);
  });
  $("qtitle").textContent = unread + " chưa xem / " + total + " cảnh báo";
  const r = rows[frame];
  $("detail").innerHTML =
    "<nav><h2>F" +
    frame +
    "　" +
    r.points +
    " điểm</h2><span>" +
    (r.iou == null
      ? "Keyframe"
      : pct(r.iou) +
        " IoU　 /　 " +
        fmt(r.error) +
        " m　 /　 " +
        fmt(r.angle, 1) +
        "°") +
    "</span></nav>";
  if (r.warning) {
    const p = document.createElement("p");
    p.textContent =
      r.points < 10
        ? "Dưới 10 điểm."
        : "Giảm " +
          pct(1 - r.points / r.reference) +
          " so với trung bình hai mốc (" +
          fmt(r.reference, 1) +
          " điểm).";
    const b = document.createElement("button");
    b.textContent = state(frame) ? "Đánh dấu chưa xem" : "Xác nhận đã xem";
    b.onclick = () => {
      if (state(frame)) localStorage.removeItem(key(frame));
      else localStorage.setItem(key(frame), "1");
      render();
    };
    $("detail").append(p, b);
  } else if (r.iou != null)
    $("detail").append("Không có cảnh báo theo ngưỡng điểm.");
}
$("plan").onchange = render;
$("report").onclick = () => show(false);
$("lab").onclick = () => show(true);
function show(lab) {
  $("results").hidden = lab;
  $("editor").hidden = !lab;
  $("report").classList.toggle("active", !lab);
  $("lab").classList.toggle("active", lab);
}
if (location.hash === "#label") show(true);
import("./label.js").catch(() => {
  $("status").textContent = "Không tải được công cụ 3D.";
});
fetch("metrics.json")
  .then((r) => r.json())
  .then((d) => {
    data = d;
    render();
  })
  .catch(() => {
    $("sample").textContent = "Không tải được số liệu.";
  });
