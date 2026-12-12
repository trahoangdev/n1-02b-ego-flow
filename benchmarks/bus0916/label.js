import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
const $ = (id) => document.getElementById(id);
const fields = ["X", "Y", "Z", "Dài", "Rộng", "Cao", "Yaw °"];
const inputs = fields.map((name) => {
  const label = document.createElement("label"),
    input = document.createElement("input");
  label.textContent = name;
  input.type = "number";
  input.step = name === "Yaw °" ? 1 : 0.1;
  input.oninput = preview;
  label.append(input);
  $("fields").append(label);
  return input;
});
let scans = [],
  anchors = {},
  index = 0,
  storageKey,
  points,
  cloud,
  box,
  controls,
  cam,
  renderer,
  scene;
let revision = 0,
  dirty = false;
const host = $("scene");
const vec = (a) => new T.Vector3(...a);
function matrix(obj) {
  const [w, x, y, z] = obj.rotation;
  return new T.Matrix4().compose(
    vec(obj.translation),
    new T.Quaternion(x, y, z, w),
    new T.Vector3(1, 1, 1),
  );
}
function velocity(keys, k, j) {
  const l = keys[keys.indexOf(k) - 1],
    r = keys[keys.indexOf(k) + 1];
  const diff = (a, b) =>
    (anchors[b][j] - anchors[a][j]) / (scans[b].t - scans[a].t);
  if (l == null) return diff(k, r);
  if (r == null) return diff(l, k);
  const u = (scans[k].t - scans[l].t) / (scans[r].t - scans[l].t);
  return (1 - u) * diff(l, k) + u * diff(k, r);
}
function globalBox(i) {
  if (anchors[i]) return anchors[i];
  const keys = Object.keys(anchors)
    .map(Number)
    .sort((a, b) => a - b);
  const a = keys.filter((k) => k < i).at(-1),
    b = keys.find((k) => k > i);
  if (a == null || b == null) return null;
  const u = (scans[i].t - scans[a].t) / (scans[b].t - scans[a].t);
  return anchors[a].map((v, j) => {
    const d = anchors[b][j] - v;
    if (j < 3 && $("method").value === "D") {
      const dt = scans[b].t - scans[a].t;
      return (
        v +
        d * u * u * (3 - 2 * u) +
        dt *
          u *
          (1 - u) *
          ((1 - u) * velocity(keys, a, j) - u * velocity(keys, b, j))
      );
    }
    return v + u * (j === 6 ? Math.atan2(Math.sin(d), Math.cos(d)) : d);
  });
}
function pose(i, b) {
  return scans[i].inv
    .clone()
    .multiply(
      new T.Matrix4().makeRotationZ(b[6]).setPosition(...b.slice(0, 3)),
    );
}
function count(i, b) {
  const inv = pose(i, b).invert(),
    p = new T.Vector3(),
    a = scans[i].xyz;
  let n = 0;
  for (let j = 0; j < a.length; j += 3) {
    p.fromArray(a, j).applyMatrix4(inv);
    if (
      Math.abs(p.x) <= b[3] / 2 + 1e-6 &&
      Math.abs(p.y) <= b[4] / 2 + 1e-6 &&
      Math.abs(p.z) <= b[5] / 2 + 1e-6
    )
      n++;
  }
  return n;
}
function init() {
  scene = new T.Scene();
  cam = new T.PerspectiveCamera(45, 1, 0.1, 350);
  cam.up.set(0, 0, 1);
  renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setClearColor(0x08111b);
  host.append(renderer.domElement);
  controls = new OrbitControls(cam, renderer.domElement);
  controls.addEventListener("change", draw);
  new ResizeObserver(() => {
    if (!host.clientWidth) return;
    cam.aspect = host.clientWidth / host.clientHeight;
    cam.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
    draw();
  }).observe(host);
  box = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry()),
    new T.LineBasicMaterial({ color: 0xffad53 }),
  );
  scene.add(box, new T.AxesHelper(4));
  renderer.domElement.ondblclick = (e) => {
    const rect = host.getBoundingClientRect(),
      ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      ),
      cam,
    );
    const p = ray.ray.intersectPlane(
      new T.Plane(new T.Vector3(0, 0, 1), -Number(inputs[2].value)),
      new T.Vector3(),
    );
    if (p) {
      inputs[0].value = p.x.toFixed(3);
      inputs[1].value = p.y.toFixed(3);
      preview();
    }
  };
}
function draw() {
  renderer.render(scene, cam);
}
function draft() {
  const values = inputs.map((e) => e.valueAsNumber);
  if (!values.every(Number.isFinite) || values.slice(3, 6).some((x) => x <= 0))
    return null;
  return [
    ...vec(values).applyMatrix4(scans[index].world).toArray(),
    ...values.slice(3, 6),
    (values[6] * Math.PI) / 180,
  ];
}
function preview() {
  dirty = true;
  display(draft(), "Nháp");
}
let image,
  renderId = 0;
function project(b) {
  const s = scans[index],
    ctx = $("back").getContext("2d");
  ctx.clearRect(0, 0, 800, 450);
  if (!image) return;
  ctx.drawImage(image, 0, 0, 800, 450);
  if (!b) return;
  const m = s.camera
    .clone()
    .multiply(
      new T.Matrix4().makeRotationZ(b[6]).setPosition(...b.slice(0, 3)),
    );
  const corners = Array.from({ length: 8 }, (_, n) =>
    vec(
      b.slice(3, 6).map((v, j) => v * ((n >> j) & 1 ? 0.5 : -0.5)),
    ).applyMatrix4(m),
  );
  const k = s.k;
  const xy = (p) => [
    (((k[0][0] * p.x) / p.z + k[0][2]) * 800) / image.width,
    (((k[1][1] * p.y) / p.z + k[1][2]) * 450) / image.height,
  ];
  ctx.strokeStyle = "#ffad53";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let n = 0; n < 8; n++)
    for (const mask of [1, 2, 4]) {
      if (n & mask) continue;
      const a = corners[n].clone(),
        c = corners[n | mask].clone();
      if (a.z < 0.01 && c.z < 0.01) continue;
      if (a.z < 0.01) a.lerp(c, (0.01 - a.z) / (c.z - a.z));
      if (c.z < 0.01) c.lerp(a, (0.01 - c.z) / (a.z - c.z));
      ctx.moveTo(...xy(a));
      ctx.lineTo(...xy(c));
    }
  ctx.stroke();
}
function display(b, label) {
  project(b);
  box.visible = !!b;
  $("set").disabled = !b;
  if (b) {
    const m = pose(index, b);
    box.position.setFromMatrixPosition(m);
    box.quaternion.setFromRotationMatrix(m);
    box.scale.set(...b.slice(3, 6));
    $("info").textContent =
      label + " · " + count(index, b) + " điểm LiDAR trong box";
  } else $("info").textContent = "Kiểm tra tọa độ và kích thước.";
  draw();
}
function go(i) {
  if (!scans[i] || (dirty && !confirm("Bỏ chỉnh sửa chưa xác nhận?"))) return;
  const delta = cam.position.clone().sub(controls.target);
  index = i;
  dirty = false;
  const current = ++renderId;
  image?.close();
  image = null;
  createImageBitmap(scans[i].jpeg)
    .then((bitmap) => {
      if (current !== renderId) {
        bitmap.close();
        return;
      }
      image = bitmap;
      project(dirty ? draft() : globalBox(i) || draft());
    })
    .catch(() => {
      if (current === renderId)
        $("status").textContent = "Không đọc được camera sau ở F" + i;
    });
  if (cloud) {
    scene.remove(cloud);
    cloud.geometry.dispose();
    cloud.material.dispose();
  }
  points = new T.BufferGeometry();
  points.setAttribute("position", new T.BufferAttribute(scans[i].xyz, 3));
  cloud = new T.Points(
    points,
    new T.PointsMaterial({ color: 0xb8dcf6, size: 0.095 }),
  );
  scene.add(cloud);
  const b = globalBox(i);
  const values = b
    ? [
        ...vec(b).applyMatrix4(scans[i].inv).toArray(),
        ...b.slice(3, 6),
        (b[6] * 180) / Math.PI,
      ]
    : [-15, 0, -0.2, 12, 2.6, 3.3, 0];
  inputs.forEach((el, j) => (el.value = Number(values[j].toFixed(5))));
  $("label").textContent = "Xe buýt · F" + i;
  $("undo").disabled = !anchors[i];
  $("prev").disabled = i === 0;
  $("next").disabled = i === 40;
  display(
    b || draft(),
    anchors[i]
      ? "Mốc đã xác nhận"
      : b
        ? "Nội suy nháp"
        : "Box mẫu chưa xác nhận",
  );
  if (b && delta.length() < 45) {
    controls.target.copy(box.position);
    cam.position.copy(box.position).add(delta);
    controls.update();
  }
  Array.from($("timeline").children).forEach((el, n) =>
    el.classList.toggle("active", i === n),
  );
}
function refresh() {
  const keys = Object.keys(anchors)
    .map(Number)
    .sort((a, b) => a - b);
  const counts = scans.map((_, i) => {
    const b = globalBox(i);
    return b ? count(i, b) : null;
  });
  $("timeline").replaceChildren();
  let warnings = 0;
  scans.forEach((_, i) => {
    const n = counts[i],
      el = document.createElement("button");
    const a = keys.filter((k) => k < i).at(-1),
      b = keys.find((k) => k > i);
    el.textContent =
      "F" + i + (anchors[i] ? " ◆" : "") + (n == null ? "" : " · " + n);
    if (
      n != null &&
      !anchors[i] &&
      (n < 10 || n < (counts[a] + counts[b]) / 4)
    ) {
      warnings++;
      el.className = "warn";
      el.textContent += " !";
      el.title = n < 10 ? "Dưới 10 điểm" : "Dưới 50% trung bình hai mốc";
    }
    el.onclick = () => go(i);
    $("timeline").append(el);
  });
  $("notice").textContent =
    warnings +
    " cảnh báo ít điểm (!) · ◆ Mốc · Số sau frame là số điểm trong box. Chọn frame để xem và chỉnh.";
  go(index);
}
function save(b) {
  const next = { ...anchors };
  if (b) next[index] = b;
  else delete next[index];
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    $("status").textContent = "Không lưu được mốc trên trình duyệt.";
    return;
  }
  dirty = false;
  anchors = next;
  refresh();
}
$("method").onchange = () => {
  if (dirty && !confirm("Bỏ chỉnh sửa chưa xác nhận?")) {
    $("method").value = $("method").value === "C" ? "D" : "C";
    return;
  }
  dirty = false;
  refresh();
};
$("set").onclick = () => {
  const b = draft();
  if (b) save(b);
};
$("undo").onclick = () => {
  if (anchors[index] && confirm("Bỏ mốc F" + index + " và tính lại nội suy?"))
    save(null);
};
$("prev").onclick = () => go(index - 1);
$("next").onclick = () => go(index + 1);
$("top").onclick = () => {
  controls.target.set(0, 0, 0);
  cam.position.set(0, -0.01, 90);
  controls.update();
};
$("orbit").onclick = () => {
  cam.position.copy(controls.target).add(new T.Vector3(18, -22, 14));
  controls.update();
};
$("focus").onclick = () => {
  if (box.visible) {
    controls.target.copy(box.position);
    cam.position.copy(box.position).add(new T.Vector3(0, -0.01, 25));
    controls.update();
  }
};
$("download").onclick = () => {
  const rows = scans
    .map((s, i) => ({
      frame: i,
      timestamp_us: s.t,
      source: anchors[i] ? "confirmed" : "interpolated",
      box: globalBox(i),
    }))
    .filter((r) => r.box);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          {
            scene: "scene-0916",
            track: "bus-1",
            coordinates: "global xyz lwh yaw_rad",
            draft: true,
            method: $("method").value,
            rows,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  a.download = "scene-0916-bus-draft.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("folder").onchange = async (e) => {
  const run = ++revision;
  $("status").textContent = "Đang đọc LiDAR cục bộ…";
  try {
    const files = new Map(
      Array.from(e.target.files, (f) => [
        f.webkitRelativePath.split("/").slice(1).join("/"),
        f,
      ]),
    );
    const m = JSON.parse(await files.get("manifest.json").text());
    if (m.scene !== "scene-0916" || m.frames.length !== 41) throw Error();
    const next = [];
    for (const f of m.frames) {
      const s = f.sensors.LIDAR_TOP,
        world = matrix(s.ego_pose).multiply(matrix(s.calibrated_sensor));
      const bin = new Float32Array(await files.get(s.filename).arrayBuffer());
      if (run !== revision) return;
      if (
        !bin.length ||
        bin.length % 5 ||
        f.frame_index !== next.length ||
        !Number.isSafeInteger(s.timestamp_us) ||
        s.timestamp_us <= (next.at(-1)?.t ?? 0)
      )
        throw Error();
      const xyz = new Float32Array((bin.length * 3) / 5);
      for (let j = 0; j < bin.length; j += 5)
        xyz.set(bin.subarray(j, j + 3), (j / 5) * 3);
      const back = f.sensors.CAM_BACK;
      const camera = matrix(back.ego_pose)
        .multiply(matrix(back.calibrated_sensor))
        .invert();
      next.push({
        camera,
        k: back.calibrated_sensor.camera_intrinsic,
        jpeg: files.get(back.filename),
        world,
        inv: world.clone().invert(),
        t: s.timestamp_us,
        xyz,
      });
    }
    $("workspace").hidden = false;
    if (!scene) init();
    scans = next;
    storageKey = "bus-v1-" + m.scene_token;
    anchors = JSON.parse(localStorage.getItem(storageKey) || "{}");
    index = 0;
    dirty = false;
    $("top").click();
    refresh();
    $("status").textContent =
      "Đã đọc 41 frame LiDAR trên máy. Box mẫu cần được chỉnh trước khi xác nhận.";
  } catch {
    if (run === revision)
      $("status").textContent =
        "Không mở được dữ liệu. Kiểm tra WebGL và chọn đúng thư mục scene-0916 có đủ 41 file LiDAR.";
  }
};
