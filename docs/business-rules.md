# Quy tắc nghiệp vụ

Nguồn: Proposal v0.6 §3.0–3.4, §4, §5, §6. Những quy tắc này là requirement, không phải trạng thái implementation.

## Track lifecycle

Track tạo cùng keyframe đầu tiên; ID UUID server-generated, bất biến và không tái sử dụng (starter design). `start_frame` là frame mốc đầu trong khoảng tồn tại; `end_frame` inclusive hoặc null. Khi xóa mốc đầu hoặc thêm mốc sớm hơn, update start nhất quán với mốc đầu và yêu cầu xác nhận phạm vi nếu cần; không tự suy ra outside. Xóa mốc cuối phải bị từ chối; Delete Track explicit soft delete (đề xuất); thu hồi annotation và obsolete warning. Không tự nối track qua khoảng biến mất. Chuyển frame trong cùng scene/workspace giữ selected track kể cả thiếu nhãn; đổi workspace/scene reset selection. Không coi ID persistence là motion tracking.

## Trạng thái hình học và review

| Source | Persist | Dùng làm anchor | QC | Export |
|---|---|---|---|---|
| keyframe | yes | yes | yes | khi nghiệm thu |
| interpolated | yes | no | yes | khi nghiệm thu |
| extrapolated | yes | no | yes | khi nghiệm thu |
| preview | no | no | no | no |
| none/outside | no | no | no | no |

`review_status=pending/accepted/rejected` là chiều trạng thái riêng. Xác nhận hình học làm mốc không đồng nghĩa toàn chuỗi đạt nghiệm thu. Thao tác review chính thức cần được thiết kế T07; chỉnh một nhãn dự đoán chỉ lưu khi explicit Set Keyframe hoặc use case review được xác định. Điều hướng hoặc chỉnh thử không ghi DB.

## Preview tại frame đang xem

Với mọi track không deleted, trong [start,end] (end null: chưa biết), có keyframe source <= target:

1. Nếu có annotation hiện hành thì render annotation, không tạo Preview đè.
2. Nếu thiếu nhãn, chọn anchor xác nhận gần nhất tại hoặc trước target; giữ global cuboid pose, lớp, size, track ID; transform sang LiDAR target khi render.
3. Trả transient Preview distinct style; không persist, QC, export, propagate. Nếu metadata thiếu thì lỗi/cảnh báo, không copy tọa độ LiDAR cũ. Track selection chỉ highlight/edit. Preview ngoài extrapolation horizon vẫn hợp lệ trong lifespan.

## Propagation

Per-track, sorted confirmed keyframes; timestamps tăng nghiêm ngặt. Tối thiểu 2 mốc riêng track. Nội suy center và orientation theo timestamp global; starter chọn lerp LWH giữa anchors, SLERP quaternion. Ngoại suy constant velocity + shortest-arc angular velocity, giữ LWH mốc cuối; giới hạn chỉ số `K2 + (K2-K1)`, clamp scene_last/end. Không ghi đè keyframe. Recompute đoạn có endpoint thay đổi; giữ đoạn không ảnh hưởng và revision của nó. Retraction vùng cũ ngoài horizon. Đánh dấu QC cũ obsolete và review pending cho nhãn thực sự thay đổi. Không tự mở rộng từ prediction.

| Mốc | Nội suy | Ngoại suy | Preview ví dụ |
|---|---|---|---|
| F0 | — | — | F4 khi xem |
| F0,F4 | F1–F3 | F5–F8 | F12 khi xem |
| F0,F4,F7 | F1–F3,F5–F6 | F8–F10 | F12 khi xem |
| F0,F4,F7,F8 | F1–F3,F5–F6 | F9 | F10 (nhãn cũ thu hồi) |

End F6 với F0,F4 chỉ được ngoại suy F5,F6; end trước anchor xác nhận phải báo 409, không tự xóa. Nếu chỉ còn một mốc, thu hồi tất cả generated. Geometry và plan reference chưa thực hiện persistence/segment diff; T05 chịu trách nhiệm.

## Camera và QC

Sáu camera vật lý, camera riêng pose + intrinsics + timestamp. Một cuboid global canonical, không copy state độc lập. 8 vertices + 12 edges, near-plane and image bounds clipping. Outside FOV/behind/missing metadata: không vẽ overlay; báo missing channel. Khi ảnh đổi frame, không hiển thị ảnh cũ. Giả định vật thể không đổi pose giữa timestamp; ghi chênh lệch thời gian. Xem coordinate conventions.

QC đếm điểm cùng hệ tọa độ; threshold/relative drop xác định bằng thử nghiệm, theo class/distance/neighbors nếu cần. Warning gắn annotation ID/revision + track/frame/reason/count. `unread -> acknowledged -> resolved` (cho phép xử lý trực tiếp); stale/withdrawn -> obsolete. Tiếp nhận không nghĩa đúng, resolve không tự tạo anchor, không warning không nghĩa chính xác. Jump tới đúng frame + track. Sửa Set Keyframe chạy lại QC đoạn ảnh hưởng.

## Ngoài MVP

Smart Jump/3D SOT, auto-detection, training, automatic re-identification, xử lý che khuất phức tạp, object-motion sync giữa timestamp cảm biến. Không xem tính năng phổ biến CVAT là đóng góp mới. Auth, Realtime, queue và object storage chỉ thêm nếu có nhu cầu/ADR.
