# Bàn giao Dataset và Camera Projection

Kết quả ngày 11/12/2026 trên `v1.0-mini`, scene `scene-0103`.

| Task | Kết quả đã kiểm tra | Phần chờ tích hợp |
|---|---|---|
| T01a | Adapter nạp 40 frame và 240 camera samples. API trả 12 JPEG và LiDAR XYZI ở F0/F39. LiDAR có 34.752 và 34.720 điểm, bằng devkit từng giá trị float32. Fixture kiểm tra ảnh thiếu, pose lệch timestamp và đầu vào sensor-only. | Review adapter và contract. |
| T01b | Alembic trên PostgreSQL 16 tạm. Lượt đầu thêm 1 scene, 40 frame, 240 camera samples. Lượt hai thêm 0 bản ghi. Test từ chối metadata xung đột và rollback transaction fixture. | Đối chiếu môi trường Supabase dev sau FND-02. |
| T04Pa | Python và TypeScript chạy chung fixture với hai phép xoay, extrinsics lệch, vật thể sau camera, ngoài FOV, cắt near plane và biên ảnh. | Review quy ước với T04a. |
| T04Pb | Chromium nạp đủ sáu ảnh thật trên F0 và thay cả sáu ảnh khi chuyển sang F1. Playwright kiểm tra click cạnh chọn track, cập nhật shared draft, bật/tắt overlay, frame change, zoom và pan với workspace fixture. | Nối nguồn annotation và draft thực từ T03a/T03b vào `AnnotationPage`. |
| T04Pc | Đối chiếu devkit ở F0/F39 trên đủ sáu camera. Đo sai số của 1.571 đỉnh có độ sâu qua mặt phẳng gần. Sai số tối đa 0,000002803 px với dung sai đặt trước 0,0001 px. Có 21 lượt cuboid chạm biên ảnh sau khi clip. | CAM-03 qua editor thực và CAM-05 qua QC jump chờ luồng tích hợp T03 và T06b. |

## Mở dữ liệu thật

Đặt `DATASET_ROOT` đến bộ nuScenes đã giải nén và bật `DATASET_MODE=nuscenes`. Trên máy phát triển, chạy `uv run uvicorn app.main:app --port 8000` từ `backend` và `npm run dev` từ `frontend`. Chọn `scene-0103` để kiểm tra ảnh và LiDAR. Frame API trả URL tài nguyên nội bộ và pose riêng tại timestamp từng camera.

Truyền annotation, Preview và draft hiện hành từ workspace vào `AnnotationPage`. Các overlay dùng cuboid global LWH của cùng Track ID và tự lọc theo frame. Camera click gọi `selectTrack` của workspace. Geometry dùng pose camera tại thời điểm ảnh và giữ pose vật thể cố định từ thời điểm LiDAR.

## Chép metadata vào PostgreSQL

Thiết lập `DATASET_ROOT` và bootstrap/migrate theo [hướng dẫn Supabase](supabase.md). Kiểm tra scene và số lượng hàng từ thư mục `backend`.

```sh
uv run python ../scripts/import_nuscenes.py --scene scene-0103
```

Đặt `DATABASE_URL` của DB dev đã migrate với import role được cấp rồi chạy lệnh sau.

```sh
uv run python ../scripts/import_nuscenes.py --scene scene-0103 --commit
```

Import dùng một transaction và ghi đường dẫn tương đối. Cùng dữ liệu trả 0 bản ghi mới ở lượt sau. Bản ghi cùng ID nhưng khác metadata làm dừng và rollback cả lượt. Đặt `EGOFLOW_TEST_DATABASE_URL` trỏ đến DB thử nghiệm đã migrate để bật test PostgreSQL.

## Đối chiếu pixel trên dữ liệu thật

Từ `backend`, dùng nuScenes devkit cho bước đánh giá offline. Ảnh được ghi vào thư mục reports của máy chạy.

```sh
uv run --extra dataset python ../benchmarks/scripts/validate_nuscenes_camera.py \
  --root "$DATASET_ROOT" --scene scene-0103 --frames 0 39 \
  --output ../benchmarks/reports/camera-local
```

Lệnh tạo `pixel-errors.csv` và hai ảnh lưới sáu camera ở F0 và F39. Script dùng cuboid tham chiếu offline để so sánh với devkit, giữ pose vật thể tại frame và đo sai số hình học. Chênh timestamp camera so với LiDAR từ −43,428 ms đến −0,185 ms. Góc quay ego giữa hai frame là 12,052°.

| Camera | Số đỉnh F0 + F39 | Sai số tối đa (px) | Lượt cắt biên |
|---|---:|---:|---:|
| CAM_FRONT_LEFT | 284 | 2,803 × 10⁻⁶ | 5 |
| CAM_FRONT | 256 | 3,122 × 10⁻⁸ | 1 |
| CAM_FRONT_RIGHT | 304 | 5,782 × 10⁻⁸ | 2 |
| CAM_BACK_LEFT | 244 | 8,908 × 10⁻⁹ | 3 |
| CAM_BACK | 228 | 2,730 × 10⁻¹⁰ | 6 |
| CAM_BACK_RIGHT | 255 | 7,078 × 10⁻⁷ | 4 |

Nguồn đối chiếu phép biến đổi và phép chiếu điểm là [nuScenes devkit](https://github.com/nutonomy/nuscenes-devkit/tree/master/python-sdk/nuscenes).
