# Acceptance tests

Nguồn: Proposal v0.6 §6.6 (bảng dưới đây giữ nguyên). **Tất cả TR/CAM hiện vẫn pending end-to-end**. Reference unit tests chỉ cover một phần toán học; không coi là nghiệm thu chức năng.

**Acceptance tests bắt buộc cho Track Management, lan truyền và camera**

| Mã kiểm thử | Thao tác | Kết quả mong đợi |
|---|---|---|
| TR-01 | Tạo Car_001 tại F0; jump F4 chưa có nhãn | Vẫn chọn Car_001; có Preview tại F4, không sinh ID hoặc nhãn F1–F3; hủy Preview không đổi dữ liệu. |
| TR-02 | Tạo Car_002 với một mốc khi Car_001 cũng chỉ có một mốc | Không track nào lan truyền; điều kiện đủ hai mốc độc lập. |
| TR-03 | Chọn Car_001 và xác nhận F4 | Cùng Track ID; nội suy F1–F3, ngoại suy F5–F8 nếu scene/phạm vi cho phép; Car_002 không thay đổi. |
| TR-04 | Xác nhận F7 cho Car_001 | Giữ F0/F4, cập nhật F5–F6 và ngoại suy F8–F10; không ghi đè mốc. |
| TR-05 | Xác nhận F8 cho Car_001 (sau TR-04) | Khoảng cuối F7–F8 chỉ một bước; ngoại suy đến F9, thu hồi F10; giữ các mốc cũ. |
| TR-06 | Xóa các mốc mới, chỉ còn F0 của Car_001 | Thu hồi nhãn sinh tự động; Car_001 vẫn có ID và một mốc, các track khác không đổi. |
| TR-07 | Lưu, tải lại scene, chọn Car_001 và nhảy tới một keyframe | ID và danh sách mốc không đổi; thao tác nhảy tới đúng mốc, không tạo ID mới. |
| TR-08 | Đặt End Track tại F6 khi Car_001 có F0 và F4 | Không còn đề xuất F7 trở đi; frame ngoài phạm vi khác frame chưa gán nhãn; nếu có mốc đã xác nhận sau điểm kết thúc, phải yêu cầu giải quyết xung đột thay vì tự xóa mốc. |
| TR-09 | Nhấn cảnh báo QC của một track; xác nhận đã tiếp nhận | Đúng frame và Track ID, không tạo keyframe; nếu nhãn bị sửa/thu hồi, cảnh báo cũ phải được đánh dấu hết hiệu lực hoặc cập nhật. |
| TR-10 | Export kết quả khi còn Preview chưa xác nhận | Nhãn cùng vật thể giữ Track ID xuyên frame; không xuất Preview, không xuất trùng cặp track/frame hoặc nhãn ngoài phạm vi đã xác nhận; thiếu nhãn phải được báo trước nghiệm thu. |
| TR-11 | Tạo ba track ở F0; chọn một track và jump F4 | Cả ba Preview tự xuất hiện, mỗi track giữ ID riêng; chỉ track được xác nhận đủ hai mốc được lan truyền. |
| TR-12 | Track có F0/F4, ngoại suy đến F8; jump F12 | Preview từ F4 hiện ở F12 nếu track hợp lệ; không sinh nhãn F9–F12. |
| TR-13 | Jump trước start_frame hoặc sau end_frame | Không hiển thị cuboid/Preview của track ngoài phạm vi; không tự nối lại track. |

**Acceptance tests cho sáu camera và phép chiếu**

| Mã kiểm thử | Thao tác | Kết quả mong đợi |
|---|---|---|
| CAM-01 | Nạp một sample nuScenes có đủ sáu camera | Sáu ảnh đúng kênh/sample; pose, K, extrinsics và timestamp đúng từng ảnh; frame đổi đồng bộ. |
| CAM-02 | Chiếu cuboid tĩnh với calibration đã biết; so với phép chiếu tham chiếu/devkit trên fixture phù hợp | Tọa độ pixel khớp trong dung sai xác định trước; kiểm tra ego tịnh tiến/xoay và camera khác pose LiDAR. |
| CAM-03 | Chọn track và chỉnh tâm, yaw, kích thước; zoom ảnh | Các overlay hợp lệ cập nhật cùng cuboid và ID, không trôi khi resize/zoom; không tạo nhãn 2D mới. |
| CAM-04 | Cuboid ngoài FOV, sau camera, cắt biên hoặc thiếu calibration | Không vẽ giả; cạnh hợp lệ được clip; kênh thiếu dữ liệu có cảnh báo riêng, không lấy ảnh cũ thay ảnh mới. |
| CAM-05 | Jump tới cảnh báo QC; ảnh/cuboid khác timestamp | Đúng track/frame, overlay dùng pose từng ảnh; ghi nhận sai lệch thời gian, không cam kết bám sát vật thể đang di chuyển. |

Các bài kiểm thử TR-01 đến TR-13 và CAM-01 đến CAM-05 cần dùng dữ liệu giả lập có kết quả mong đợi xác định trước, sau đó kiểm tra tích hợp trên nuScenes. Benchmark chỉ bắt đầu sau khi các chức năng MVP liên quan đã đáp ứng tiêu chí nghiệm thu. Smart Jump/3D SOT không đưa vào backlog bắt buộc của phiên bản này.


## Cách thực thi

- Mỗi test fixture có scene/frame indices cố định, timestamps/poses known, track IDs riêng. Chạy unit toán trước, integration service+DB disposable (không shared DB), UI E2E, sau đó nuScenes thật.
- T02/T05 kiểm tra rollback, stale revision 409, không cross-workspace/cross-scene, không overwrite anchor, xóa/thu hồi warning đúng. T03 verify selection, camera panel, draft discard. T04P so pixel reference và full clipping qua biên, resize/zoom.
- Test export: không Preview, duplicate, outside; review/completeness được báo; không leak ground truth. QC no warning không đồng nghĩa valid.
- Lưu evidence: test ID, fixture/dataset version, command, result, artifact/screenshot nếu cần, PR, người review. Không tự đánh dấu PASS. Benchmark chỉ sau toàn bộ gate tương ứng.
