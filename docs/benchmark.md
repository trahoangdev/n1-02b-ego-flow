# Benchmark plan — EgoFlow vs CVAT

Nguồn Proposal §7. Chưa có kết quả thực nghiệm. Không dùng scene synthetic để tuyên bố tiết kiệm thời gian.

## Câu hỏi

Cùng dữ liệu, nhiệm vụ, thông tin và tiêu chuẩn nghiệm thu, EgoFlow có giảm thời gian/chuỗi, số keyframe phải chỉnh tay và số lần ID đứt so với CVAT không? Có giữ chất lượng cuboid và độ đầy đủ không? Đo workflow chứ không chỉ runtime thuật toán.

## Parity gate

Cố định CVAT version từ v2.84.0 trở lên theo proposal, verify bản thực tế có 3D Track Mode, jump/interpolation và calibrated related images projection 6 camera; không giả định CVAT phải sửa từng frame. Kiểm tra import calibration/frame mapping, cùng dữ liệu LiDAR/RGB, cùng task/range/labels, cùng mức đầu vào và tiêu chuẩn chất lượng. Nếu thiếu camera/feature parity, sửa import hoặc ghi rõ và không kết luận so sánh speed công bằng. Cố định phiên bản app, dataset, hardware/browser, network, server/DB region và cache policy. Log latency, bao gồm cloud Supabase. Không chỉnh hạn chế CVAT bất công.

Nhãn reference nuScenes chỉ có trong offline evaluator/test fixtures, không đọc từ annotation API, không seed keyframe mục tiêu hoặc lộ dữ liệu cho annotator. Nếu dùng initial anchor reference, điều kiện hai công cụ phải giống nhau và ghi rõ; tách các frame target. Không đưa reference IDs vào frontend.

## Thiết kế

Chọn sample keyframes có reference, stratify: stationary ego moving; constant velocity; fast turns/lane change; accelerate; brake/stop; combined speed and heading; distant/occluded. Task/annotator/run độc lập workspace. Training/familiarization cả hai tools, counterbalance thứ tự và phân bố scene để giảm learning/memory effect. Cùng acceptance quality, đo toàn bộ task đến nghiệm thu. Chọn cỡ mẫu, ngưỡng IoU/sai số, chính sách visibility/range trước khi chạy; chưa quyết định các giá trị này. Ghi exclusions và missing data; báo theo từng task/annotator/stratum. So paired deltas và distribution; không chỉ lấy best runs.

## Metrics

| Metric | Định nghĩa đề xuất cần freeze trước benchmark |
|---|---|
| Time/sequence | elapsed từ bắt đầu task tới accepted export, gồm tạo mốc thứ hai, kiểm tra, QC, chờ render/network; tách pause được định nghĩa trước |
| Manual keyframe count | số frame/track có xác nhận hoặc chỉnh thủ công; log cả tổng số thao tác chỉnh để không đánh đồng |
| ID breaks | số mất liên tục/switch/fragment theo reference matching đã freeze; định nghĩa rõ switch vs fragmentation; UUID ổn định không đủ đảm bảo đúng vật thể |
| Manual actions | create/edit/confirm/navigate/QC events với taxonomy giống nhau cho hai tools |
| BEV IoU / 3D IoU | intersection / union trong common global coordinates, cùng geometry convention |
| Center/yaw error | Euclidean m; shortest wrapped yaw error, rad hoặc đổi degree khi report |
| Completeness | eligible frame-object pairs có accepted annotation / reference eligible pairs; báo FN/FP riêng |
| QC | precision/recall false alarms/misses so với nhãn cần sửa đã định nghĩa; review time |

% reduction = (baseline - pilot) / baseline × 100, chỉ khi baseline > 0; nếu baseline 0 report absolute. Không kết luận tiết kiệm thời gian nếu chất lượng/độ đầy đủ không đạt cùng tiêu chuẩn. Optional ablation: bật/tắt ego Preview, QC, bounded extrapolation để xác định đóng góp. Threshold QC không tune trên tập test; tách development/calibration/evaluation scenes.

## Outputs

`benchmarks/configs/protocol.example.json` chứa placeholder có chủ đích, phải điền/freeze; `benchmarks/adapters/` CVAT import/export normalization, `benchmarks/evaluators/` metrics, `benchmarks/scripts/` chạy offline. Các module evaluator chưa triển khai. Lưu raw events/results ngoài git; commit config, code, aggregate report đã ẩn danh, reproduce version/seed. Không tuyên bố mức cải thiện trước khi đo.

References: [CVAT 3D annotation](https://docs.cvat.ai/docs/manual/basics/3d-object-annotation/), [CVAT release v2.84.0](https://github.com/cvat-ai/cvat/releases/tag/v2.84.0), [nuScenes data format](https://www.nuscenes.org/data-format). Baseline version/parity cần xác minh trực tiếp khi T08.
