# T06 / T08 · Xe buýt scene-0916

Mục tiêu là đo riêng ảnh hưởng của bù ego, cách xoay và quỹ đạo lên cùng một track. Đây là thí nghiệm ngoại tuyến và trình thử nháp độc lập. Chưa nghiệm thu TR-09 hoặc CAM-05 trên Studio.

## Kết quả trên 36 frame cùng được dự đoán

Dùng 5 mốc chuẩn ở F0, F10, F20, F30, F40. Tính theo thời gian LiDAR, nội suy kích thước tuyến tính. A nội suy trực tiếp tọa độ LiDAR qua các frame rồi đưa kết quả về global để chấm. B–D dùng global. A/B mô phỏng, chưa chạy CVAT. Mọi frame ngoài mốc đều được chấm.

| Phương án | BEV IoU | Lệch tâm 3D | Lệch yaw | Cảnh báo |
|---|---:|---:|---:|---:|
| A · LiDAR, linear, Euler cung ngắn | 21,46% | 6,30 m | 12,93° | 29 |
| B · Global, linear, Euler cung ngắn | 62,64% | 1,04 m | 4,59° | 11 |
| C · Global, linear, SLERP | 62,64% | 1,04 m | 4,59° | 11 |
| D · Global, Hermite, SLERP | 74,72% | 0,53 m | 4,59° | 15 |

B và C trùng trên track chỉ có yaw. D dùng đạo hàm sai phân theo thời gian tại mốc, một phía ở hai đầu. Cần thêm mốc để khác tuyến tính khi chỉ có hai điểm. Hermite có thể vượt quá điểm dừng. Các mốc lấy từ nhãn chuẩn nên không suy ra thời gian thao tác hay năng suất thực tế.

Trên cùng 31 frame ngoài hợp các mốc, D đạt 76,24% với mốc mỗi 10 frame, 86,60% khi bổ sung F5 và F8, 93,11% với mốc mỗi 5 frame. F5, F8 đã chọn sau khi xem lỗi nên chỉ là phân tích trên ca đã biết.

QC thử nghiệm đếm điểm LiDAR trong box, kể cả mặt biên. Cảnh báo dưới 10 điểm hoặc dưới một nửa trung bình hai mốc. F6 ở C có 204 điểm so với mốc trung bình 332, không báo dù IoU 10,69%. Cần kiểm tra hình học và ảnh, không dùng số điểm làm tiêu chí duyệt. Chưa hiệu chỉnh ngưỡng trên tập độc lập.

## Tái hiện

Chạy từ root với Python 3.12 trong môi trường backend có extra dev và shapely 2. FRONTEND dùng npm ci trong frontend. ROOT_MINI trỏ tới thư mục v1.0-mini của gói benchmark có scenes và benchmark_reference.

```sh
export PYTHONPATH=backend
mkdir -p benchmarks/results/web
python -m pytest benchmarks/bus0916/test_run.py
python benchmarks/bus0916/run.py "$ROOT_MINI" benchmarks/results/web/metrics.json
cp benchmarks/bus0916/site/* benchmarks/results/web/
NODE_PATH=frontend/node_modules frontend/node_modules/.bin/esbuild benchmarks/bus0916/label.js --bundle --minify --outfile=benchmarks/results/web/label.js
python -m http.server 8826 --bind 127.0.0.1 --directory benchmarks/results/web
```

Với Chromium Playwright đã cài, chạy ở terminal khác và giữ ảnh test ngoài git.

```sh
node benchmarks/bus0916/test.cjs http://127.0.0.1:8826 "$ROOT_MINI/scenes/scene-0916" benchmarks/results
```

Chỉ triển khai thư mục web đã dựng, không cần thông tin đăng nhập DB. Trang báo cáo chỉ có số đo. Tab Gán nhãn 3D đọc manifest, LiDAR và camera sau từ thư mục scene-0916 do người dùng chọn. Không đọc nhãn chuẩn. Nhấp đúp để đặt tâm, chỉnh XYZ LiDAR, LWH mét và yaw global, xác nhận mốc. Hai chế độ nháp dùng yaw cung ngắn tương đương SLERP cho box dựng đứng. Mốc lưu theo scene trong localStorage, xuất JSON nháp global cho một xe buýt. Không đồng bộ nhiều người, không ghi annotation hoặc cảnh báo chính thức vào DB. Ảnh dùng pose tại timestamp camera, giả định vật thể đứng yên giữa hai lần lấy mẫu.
