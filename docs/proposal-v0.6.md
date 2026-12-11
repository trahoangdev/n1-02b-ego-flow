# ĐỀ XUẤT ĐỒ ÁN

## Gán nhãn Cuboid 3D bán tự động dựa trên Keyframe và Ego-pose

*Keyframe-based Semi-automatic 3D Cuboid Annotation with Ego-motion Compensation*

**Mã đề:** N1-02B · **Nhóm:** G05-T039  
**Dữ liệu dự kiến:** nuScenes · **Phiên bản:** Proposal v0.6 · **Bàn giao:** rà soát codebase và phân rã task

### 1. Bối cảnh và vấn đề thực tiễn

Dữ liệu LiDAR trong phát triển hệ thống xe tự hành cần được gán nhãn vật thể bằng hộp giới hạn ba chiều (cuboid 3D), mô tả vị trí, kích thước, hướng và định danh của vật thể tại từng thời điểm. Một vật thể thường xuất hiện qua nhiều frame liên tiếp, khiến quá trình gán nhãn, điều chỉnh và kiểm tra thủ công trở nên tốn thời gian.

Ngoài chuyển động của vật thể, xe thu thập dữ liệu (ego vehicle) cũng thay đổi vị trí và hướng. Ngay cả với vật thể đứng yên, cuboid vẫn cần thay đổi trong hệ tọa độ LiDAR của từng frame. Việc sao chép trực tiếp nhãn giữa các frame có thể gây sai lệch.

Lan truyền ngay từ một nhãn khởi tạo cũng có hạn chế: chưa đủ thông tin để ước lượng chuyển động của vật thể, dễ tạo ra nhiều đề xuất cần sửa. Nếu annotator phải liên tục chuyển sang frame kế tiếp để kiểm tra và chỉnh sửa, lợi ích của tự động hóa bị giảm đáng kể.

### 2. Mục tiêu đồ án

Xây dựng ứng dụng web (WebApp) gán nhãn cuboid 3D bán tự động theo hướng **Keyframe-first**, cho phép annotator làm việc theo từng vật thể và từng đoạn thời gian thay vì phải thao tác tuần tự trên mọi frame.

- Duy trì Track ID xuyên suốt các frame, quản lý keyframe theo từng vật thể và giữ lựa chọn track khi điều hướng, kể cả khi frame đích chưa có nhãn.
- Sử dụng ego-pose và hiệu chuẩn cảm biến để bù chuyển động của xe thu thập dữ liệu.
- Tự hiển thị cuboid của tất cả track hợp lệ tại frame đang xem, kể cả khi chưa được chọn hoặc mới có một mốc; Preview bù ego-pose hỗ trợ tạo mốc mới. Chỉ sinh nhãn hàng loạt khi riêng track đó có ít nhất hai mốc xác nhận.
- Đồng bộ cuboid 3D với các góc nhìn trực giao và phép chiếu trên sáu ảnh camera RGB của nuScenes để annotator dễ đối chiếu vật thể.
- Giới hạn phạm vi ngoại suy theo khoảng cách giữa hai keyframe gần nhất, tránh lan truyền không kiểm soát.
- Chủ động phát hiện cuboid có ít điểm LiDAR bất thường, thông báo và hỗ trợ người dùng truy cập trực tiếp frame cần kiểm tra.
- Đánh giá hiệu quả thao tác và chất lượng đầu ra so với công cụ CVAT trên cùng dữ liệu và tiêu chuẩn nghiệm thu, đặc biệt ở các tình huống chuyển động phức tạp.

**Định hướng giải pháp:** Ego-pose là nền tảng hình học; keyframe là trung tâm của quy trình; nội suy và ngoại suy có giới hạn là cơ chế hỗ trợ; QC chủ động giúp ưu tiên công việc kiểm tra. Annotator vẫn chịu trách nhiệm về nhãn cuối cùng.

### 3. Ý tưởng giải pháp

**3.0. Quản lý Track (Track-centric) — yêu cầu bắt buộc của MVP**

Mỗi vật thể được gán một `track_id` ổn định khi khởi tạo. Trong phạm vi proposal, Object ID của một vật thể được hiểu là Track ID (`track_id`), không phải ID riêng của từng cuboid ở từng frame. Các keyframe và nhãn sinh tự động đều thuộc track này. Thiết kế tham chiếu Track Mode của CVAT [2], nhưng áp dụng quy tắc Keyframe-first và ngoại suy có giới hạn của đồ án.

Track Management là quản lý định danh và trạng thái dữ liệu, không phải thuật toán Object Tracking. Giữ Track ID không có nghĩa là biết vị trí hiện tại của vật thể, tự xác nhận vật thể còn xuất hiện hoặc đã có cuboid ở tất cả frame. Một track có thể tồn tại trong danh sách dù mới có một keyframe hoặc frame đang xem chưa có nhãn.

**Quy tắc nghiệp vụ bắt buộc**

- Tạo vật thể mới: cấp một Track ID duy nhất trong scene; tạo keyframe đầu tiên. Không tái sử dụng ID đã xóa cho vật thể khác.
- Chuyển frame: giữ `selected_track_id` trong cùng scene, không sinh ID mới. Danh sách track và danh sách keyframe vẫn truy cập được khi frame đích chưa có cuboid.
- Chọn frame đích: tự hiển thị tất cả track hợp lệ, không phụ thuộc `selected_track_id`. Với từng track, ưu tiên nhãn hiện có; nếu chưa có nhãn, hiển thị Preview bù ego-pose theo mục 3.1. Track được chọn chỉ quyết định highlight và thao tác chỉnh sửa, không quyết định track nào được tạo Preview. Không tự tạo keyframe hoặc tự nhận diện vật thể.
- Bổ sung keyframe: người dùng xác nhận đúng vật thể và thao tác Set Keyframe để tạo/cập nhật mốc của chính track đang chọn, kể cả tại frame xa hơn vùng ngoại suy hiện tại. Mỗi cặp `(track_id, frame_id)` có tối đa một keyframe đã xác nhận. Điều kiện hai keyframe được xét độc lập theo từng track, không phải theo tổng số keyframe của scene.
- Cập nhật: thêm, sửa, xóa keyframe theo đúng Track ID; tính lại các đoạn bị ảnh hưởng. Nếu chỉ còn một mốc, thu hồi toàn bộ nhãn sinh tự động của track đó, nhưng giữ mốc và ID. Nếu xóa mốc cuối, cần thao tác xóa track rõ ràng hoặc không cho xóa cho đến khi người dùng quyết định; không tạo ID mới âm thầm. Không ảnh hưởng đến các track khác.
- Phạm vi tồn tại: phân biệt frame chưa gán nhãn, frame có nhãn dự đoán và frame được xác nhận vật thể không còn xuất hiện. Cung cấp End Track/Outside để người dùng xác định giới hạn kết thúc; không ngoại suy vượt giới hạn. Quy ước đề xuất: `end_frame` là frame cuối còn tồn tại, `null` là chưa xác nhận kết thúc. MVP quản lý một khoảng tồn tại liên tục cho mỗi track; trường hợp mất dấu rồi xuất hiện trở lại cần người dùng xử lý, không tự nối ID. Không suy diễn vật thể đã biến mất chỉ vì chưa có nhãn hoặc ít điểm.
- Lưu/khôi phục: lưu Track ID, danh sách mốc, phạm vi tồn tại, trạng thái nhãn và QC; tải lại không cấp ID mới. Export giữ nguyên Track ID ở tất cả nhãn của cùng vật thể, không xuất Preview.

**Ví dụ: quản lý độc lập nhiều vật thể trong scene F0–F12**

| Track ID | Keyframe xác nhận | Nội suy | Ngoại suy | Trạng thái |
|---|---|---|---|---|
| Car_001 | F0, F4, F7 | F1–F3, F5–F6 | F8–F10 | Đủ mốc |
| Car_002 | F2, F5 | F3–F4 | F6–F8 | Đủ mốc |
| Car_003 | F3 | Chưa có | Chưa có | Chờ mốc thứ hai |

Ví dụ chưa xác nhận điểm kết thúc. Khi nhảy đến F9, Car_001 hiển thị nhãn ngoại suy hiện có; Car_002 và Car_003 tự hiển thị Preview dù không được chọn. Car_003 chưa có nhãn sinh tự động tại F4–F8. Nếu người dùng xác nhận Car_003 tại F9, chỉ track này có thêm mốc F9 và được lan truyền; các track còn lại không thay đổi.

**Mô hình dữ liệu logic đề xuất để đối chiếu codebase** (không áp đặt tên bảng, thư viện hoặc công nghệ):

| Thực thể | Dữ liệu tối thiểu |
|---|---|
| Track | `scene_id`, `track_id`, `class_id`, `start_frame`, `end_frame` (nullable) |
| Camera sample | `frame_id`, `channel`, `sample_data_id`, `timestamp`, đường dẫn ảnh, kích thước ảnh, intrinsics, extrinsics, ego-pose tương ứng |
| Keyframe | `track_id`, `frame_id`, `timestamp`, `center`, `size`, `orientation`; mốc do người dùng xác nhận |
| Frame annotation | `track_id`, `frame_id`, hình học cuboid, `source` (keyframe/interpolated/extrapolated), trạng thái nghiệm thu; tối đa một nhãn hiện hành cho một track tại một frame |
| Preview | `track_id`, `target_frame_id`, hình học tạm; không phải nhãn chính thức, không tham gia export/lan truyền |
| QC warning | `scene_id`, `track_id`, `frame_id`, lý do, số điểm, trạng thái tiếp nhận/xử lý; liên kết với phiên bản nhãn được kiểm tra |

Khuyến nghị lưu hình học mốc trong hệ tọa độ thế giới hoặc ghi rõ hệ tọa độ của từng mốc để chuyển đổi nhất quán; thống nhất thứ tự kích thước, đơn vị, quy ước hướng và timestamp. Trạng thái chọn track trên giao diện độc lập với danh sách cuboid đang hiển thị tại frame hiện tại. Đối với thiết kế lưu trữ cụ thể, nhóm triển khai cần kiểm tra cấu trúc codebase hiện tại trước khi quyết định tái sử dụng hay thay đổi.

**3.1. Khởi tạo và chuyển frame (Keyframe-first)**

Annotator tạo cuboid tại F0, cấp Track ID và xác nhận keyframe đầu tiên. Khi chuyển sang bất kỳ frame nào, hệ thống duy trì trải nghiệm Track Mode: tự hiển thị cuboid của tất cả track hợp lệ tại frame đang xem. Với mỗi track, ưu tiên nhãn hiện có (keyframe, nội suy, ngoại suy); nếu chưa có nhãn thì tạo Preview có bù ego-pose tại frame đích. Không bắt buộc người dùng chọn từng track để gọi cuboid ra.

**Automatic Track Preview (MVP bắt buộc):** dùng keyframe đã xác nhận gần nhất tại hoặc trước frame đích làm nguồn; giữ Track ID, lớp và kích thước; chuyển tâm và hướng sang hệ LiDAR đích. Track hợp lệ khi frame không nằm trước mốc bắt đầu, không vượt điểm kết thúc đã xác nhận và có mốc nguồn phù hợp. Nếu chưa xác nhận kết thúc, Preview được phép xuất hiện ở các frame sau mốc đầu, nhưng không chứng minh vật thể vẫn còn tồn tại. Người dùng có thể ẩn, chọn hoặc chỉnh từng Preview, xác nhận đúng vật thể hay đánh dấu Outside/End Track. Không ghi đè nhãn hiện có, không tạo nhãn tại các frame bị bỏ qua.

**Phân biệt hai cơ chế:** giới hạn ngoại suy chỉ giới hạn việc sinh nhãn hàng loạt, không giới hạn khả năng hiển thị Preview ở frame đang xem. Ví dụ, F0 và F4 là mốc, ngoại suy đến F8; khi jump F12 vẫn hiển thị Preview từ F4 nếu track chưa kết thúc, nhưng không sinh nhãn F9–F12. Preview có kiểu nét/màu riêng; việc điều hướng hoặc chỉnh thử chưa xác nhận không biến Preview thành nhãn/keyframe.

**Cơ chế bắt buộc:** Chuyển cuboid từ LiDAR nguồn sang hệ ego nguồn, rồi sang hệ thế giới; sau đó dùng ego-pose và hiệu chuẩn cảm biến của frame đích để chuyển ngược từ hệ thế giới sang LiDAR đích. Cả tâm và hướng cuboid đều được biến đổi. Nếu giao diện đã hiển thị dữ liệu trong hệ thế giới, không áp dụng biến đổi lần thứ hai.

Preview giả định vật thể giữ nguyên pose trong hệ thế giới, không phải kết quả object tracking. Ego-pose chỉ bù chuyển động của xe thu thập dữ liệu; không cung cấp vận tốc hay quỹ đạo của vật thể khi mới có một keyframe.

| Ví dụ (chuyển động một chiều) | F0 | F4 |
|---|---:|---:|
| Vị trí ego trong hệ thế giới | 0 m | 5 m |
| Vị trí tương đối của vật thể đứng yên | 20 m | 15 m |
| Vị trí tương đối nếu vật thể tiến thêm 8 m | 20 m | 23 m |
| Preview có bù ego-pose | 20 m | 15 m |

Ví dụ bỏ qua góc xoay và độ lệch lắp đặt cảm biến. Preview khớp với vật thể đứng yên trong điều kiện biến đổi chính xác, nhưng lệch 8 m nếu vật thể di chuyển như ví dụ.

Annotator chọn một Preview, xác định đúng vật thể bằng point cloud và sáu ảnh RGB có projection (mục 3.4), dùng thao tác đặt lại tâm hoặc chỉnh vị trí/hướng nếu cần, rồi chọn **Set Keyframe** để xác nhận F4. Chỉ track vừa xác nhận được tính lại. Nếu không tìm thấy vật thể, người dùng có thể chọn frame gần hơn hoặc hủy Preview; nếu thiếu metadata, hệ thống báo lỗi thay vì sao chép tọa độ cũ. Preview chưa xác nhận không được lưu như nhãn chính thức, không được xuất, không tham gia QC nhãn chính thức, không kích hoạt nội suy/ngoại suy và không được dùng để nối dài track. Chỉ nhảy frame không được xem là xác nhận.

**3.2. Bù chuyển động ego và nội suy (Interpolation)**

Khi một track có đủ hai keyframe đã xác nhận của chính Track ID đó, hệ thống nội suy tâm và hướng trong hệ tọa độ thế giới theo timestamp; kích thước được duy trì hoặc điều chỉnh nhất quán theo các mốc. Kết quả được chuyển về hệ tọa độ LiDAR tương ứng để hiển thị. Keyframe trong công cụ là mốc do annotator xác nhận, không nhất thiết đồng nghĩa với keyframe của bộ dữ liệu nuScenes.

**Kiểm thử kỹ thuật trước benchmark:** Đối chiếu phép biến đổi theo nuScenes devkit [1] khi ego tịnh tiến hoặc xoay, cảm biến có độ lệch vị trí/góc xoay, biến đổi khứ hồi và vật thể di chuyển. Xác minh Preview không tự trở thành keyframe khi chuyển frame.

**3.3. Ngoại suy có giới hạn (Bounded Extrapolation)**

Hai keyframe gần nhất cung cấp thông tin ước lượng chuyển động, trong đó keyframe cuối là điểm xuất phát dự đoán. Phương án ban đầu sử dụng vận tốc và biến thiên hướng ước lượng từ hai mốc theo timestamp thực tế. Số bước frame được ngoại suy tối đa bằng khoảng cách chỉ số giữa hai keyframe gần nhất.

> **Quy tắc:** Với hai keyframe gần nhất có chỉ số K₁ và K₂ (K₁ < K₂), đặt ΔF = K₂ − K₁. Ngoại suy từ K₂ + 1 đến tối đa K₂ + ΔF, không vượt cuối scene hoặc phạm vi tồn tại đã xác nhận của vật thể.

Khi thêm hoặc sửa keyframe, hệ thống chỉ tính lại các đoạn nội suy bị ảnh hưởng và cập nhật vùng ngoại suy nếu cặp mốc cuối thay đổi. Các đề xuất cũ nằm ngoài giới hạn mới được thu hồi; các keyframe đã xác nhận không bị ghi đè. Nhãn dự đoán không được tự trở thành keyframe để tiếp tục lan truyền.

**Ví dụ minh họa:** Xe A xuất hiện trong chuỗi F0–F12, với cùng một Object ID xuyên suốt.

| Keyframe đã xác nhận | Nội suy | Ngoại suy có giới hạn | Chưa đề xuất |
|---|---|---|---|
| F0 | Chưa thực hiện | Chưa thực hiện | F1–F12 (Preview tại frame đang xem) |
| F0, F4 | F1–F3 | F5–F8 (4 bước) | F9–F12 |
| F0, F4, F7 | F5–F6; giữ F1–F3 | F8–F10 (3 bước) | F11–F12 |

Khoảng cách F0 đến F4 là 4 bước frame, không phải 3 frame trung gian. Giới hạn này kiểm soát phạm vi dự đoán, nhưng không bảo đảm độ chính xác trong mọi tình huống.

**3.4. Chiếu cuboid 3D lên sáu camera RGB (3D-to-2D Projection) — MVP bắt buộc**

Để giảm việc dò điểm LiDAR và xác nhận nhầm vật thể, WebApp hiển thị sáu ảnh RGB thực tế của nuScenes [4] cùng point cloud. Sáu kênh gồm `CAM_FRONT_LEFT`, `CAM_FRONT`, `CAM_FRONT_RIGHT`, `CAM_BACK_LEFT`, `CAM_BACK`, `CAM_BACK_RIGHT`. Đây là các camera vật lý, khác với Top/BEV, Front và Side là các góc nhìn trực giao của point cloud. CVAT đã hỗ trợ projection cuboid lên ảnh liên quan có hiệu chuẩn từ v2.84.0 [5]; vì vậy đây là chức năng nền tảng để benchmark công bằng, không phải tính mới của đồ án.

![Hình 1. Sơ đồ bố cục sáu camera và cuboid dùng chung](camera_projection_layout.png)

*Hình 1. Wireframe minh họa vị trí camera panel và overlay dùng chung Track ID; không phải ảnh nuScenes hoặc kết quả projection thực nghiệm. Chỉ vẽ cuboid trên camera có hình chiếu hợp lệ.*

| Thành phần | Yêu cầu MVP |
|---|---|
| Camera panel | Hiển thị đủ sáu kênh của frame đang xem, bố cục grid 2 × 3; cho phép phóng to từng ảnh, pan/zoom và bật/tắt overlay. Kênh thiếu ảnh được đánh dấu rõ. |
| Data contract | Mỗi ảnh có sample-data ID, timestamp, kích thước ảnh, camera intrinsics K, extrinsics và ego-pose tương ứng; liên kết đúng sample/frame LiDAR. Không dùng chung pose LiDAR cho mọi camera. |
| Projection | Chiếu 8 đỉnh và 12 cạnh của cùng cuboid 3D lên từng ảnh có vùng nhìn phù hợp; dùng đúng hiệu chuẩn, hướng trục và quy ước đơn vị. Cắt cạnh tại mặt phẳng gần và biên ảnh; không vẽ điểm ở sau camera. |
| Đồng bộ | Khi đổi frame, chọn track hoặc chỉnh tâm/kích thước/yaw, cập nhật overlay ngay trên các camera liên quan. Hiển thị cùng Track ID và trạng thái keyframe/nội suy/ngoại suy/Preview. Chọn overlay sẽ chọn cùng track; không tạo nhãn 2D độc lập. |
| Kiểm soát lỗi | Nếu thiếu ảnh, calibration hoặc pose, hiển thị cảnh báo riêng và không vẽ projection sai. Nếu cuboid ngoài FOV, không vẽ overlay; không ép cùng vật thể xuất hiện đủ sáu ảnh. |

**Chuỗi biến đổi hình học:** Lấy các đỉnh cuboid từ hệ LiDAR tại thời điểm tL, chuyển sang ego tại tL rồi global, sau đó chuyển sang ego tại thời điểm tC của ảnh và camera tương ứng. Với điểm trong hệ camera (X, Y, Z), dùng K để chiếu về pixel khi Z > 0; với ảnh đã rectified dùng mô hình pinhole phù hợp. Overlay phải khớp cả khi ảnh được resize, pan hoặc zoom. Nếu cuboid lưu ở global, bỏ bước biến đổi LiDAR nguồn để tránh bù hai lần.

Dữ liệu LiDAR và camera có thể không cùng timestamp [4]. MVP lấy ảnh liên kết với sample đã chọn, sử dụng pose riêng của mỗi cảm biến và ghi nhận chênh lệch thời gian. Giả định pose vật thể không đổi giữa hai thời điểm khi chiếu; với xe chuyển động nhanh, sai lệch do thời gian vẫn có thể tồn tại. Không hứa khớp tuyệt đối hoặc tự động tracking; đồng bộ chuyển động vật thể chính xác hơn là hướng mở rộng. Projection là hỗ trợ kiểm tra trực quan, không thay thế nhãn tham chiếu hay QC đếm điểm.



### 4. Kiểm soát chất lượng chủ động (QC)

Sau khi nội suy, ngoại suy hoặc chỉnh sửa nhãn, hệ thống đếm số điểm LiDAR nằm bên trong từng cuboid 3D, từ đó đánh dấu các trường hợp thiếu điểm hoặc giảm số điểm bất thường. Ngưỡng cảnh báo được xác định qua thử nghiệm; có thể xét khoảng cách đến cảm biến, lớp vật thể và mức điểm ở các frame lân cận để hạn chế cảnh báo nhầm.

Cảnh báo được hiển thị trong khu vực thông báo (Notification Center), kèm Frame ID, Object ID, số điểm và lý do cảnh báo. Khi người dùng nhấn vào thông báo, hệ thống chuyển trực tiếp tới đúng frame, chọn và làm nổi bật cuboid liên quan.

- **Chưa đọc:** cảnh báo mới, cần được người dùng lưu tâm.
- **Đã tiếp nhận:** người dùng xác nhận đã nhận thông tin; không bắt buộc sửa ngay và không đồng nghĩa với xác nhận nhãn đúng.
- **Đã xử lý:** người dùng đã đánh giá cảnh báo, sửa nhãn hoặc xác nhận không cần sửa.

Nếu người dùng chỉnh sửa và xác nhận cuboid làm keyframe mới, hệ thống cập nhật đoạn liên quan và chạy lại QC. Các cảnh báo được lưu trạng thái để người dùng có thể quay lại xử lý khi cần.

Ít điểm LiDAR là tín hiệu nghi ngờ, không phải bằng chứng nhãn sai: vật thể ở xa hoặc bị che khuất có thể vẫn được gán nhãn đúng. Ngược lại, cuboid sai hướng vẫn có thể chứa nhiều điểm. QC là chức năng hỗ trợ ưu tiên kiểm tra, không thay thế nghiệm thu của annotator.

### 5. Quy trình sử dụng đề xuất

1. **Nạp dữ liệu:** nhập point cloud, sáu ảnh RGB liên kết, timestamp, ego-pose và hiệu chuẩn LiDAR/camera.
2. **Tạo mốc đầu tiên:** vẽ cuboid và cấp Track ID và lưu keyframe đầu tiên tại frame được chọn.
3. **Tạo mốc thứ hai:** nhảy tới frame đích; tự hiển thị nhãn hiện có hoặc Preview bù ego-pose của tất cả track hợp lệ. Chọn vật thể cần chỉnh, đối chiếu point cloud và projection trên camera RGB, căn chỉnh rồi xác nhận mốc của track đó. Nếu chưa đủ hai mốc xác nhận, không sinh nhãn hàng loạt.
4. **Đề xuất nhãn:** nội suy giữa các keyframe; ngoại suy có giới hạn sau keyframe cuối trong hệ tọa độ thế giới.
5. **Chạy QC:** kiểm tra số điểm trong cuboid và phát sinh cảnh báo đối với nhãn có nguy cơ sai lệch.
6. **Kiểm tra theo cảnh báo:** nhấn thông báo để truy cập đúng frame và vật thể; đồng bộ các góc nhìn và overlay RGB; xác nhận đã tiếp nhận, sau đó xử lý khi phù hợp.
7. **Cập nhật:** bổ sung keyframe nếu cần, tính lại các đoạn liên quan và chạy lại QC.
8. **Nghiệm thu và xuất nhãn:** kiểm tra độ đầy đủ, chất lượng hình học, ID và phạm vi tồn tại trước khi xuất kết quả.

### 6. Phạm vi và sản phẩm dự kiến

- **Đầu vào:** chuỗi LiDAR và sáu kênh ảnh RGB nuScenes, timestamp từng cảm biến, ego-pose, intrinsics/extrinsics và nhãn khởi tạo do người dùng cung cấp.
- **Sản phẩm:** WebApp annotation tương tác tham khảo giao diện và workflow gán nhãn 3D của CVAT, có góc nhìn 3D/BEV/Front/Side, sáu camera RGB với projection 3D-to-2D, điều hướng và nhảy frame, Automatic Track Preview có bù ego-pose, đặt lại tâm và chỉnh sửa cuboid, quản lý Object ID và keyframe, nội suy, ngoại suy có giới hạn, QC và khu vực thông báo.
- **Đầu ra:** cuboid theo từng frame gồm Object ID, lớp, vị trí, kích thước, hướng, trạng thái nhãn (keyframe/nội suy/ngoại suy) và trạng thái nghiệm thu; không xuất Preview chưa xác nhận; lưu lịch sử xử lý cảnh báo phục vụ đánh giá.
- **Ngoài phạm vi cốt lõi:** tự động phát hiện mọi vật thể mới, huấn luyện mô hình nhận diện hoặc tự động bám theo vật thể khi mới có một keyframe, hoặc giải quyết đầy đủ bài toán tracking và che khuất phức tạp. Người dùng xác nhận phạm vi xuất hiện và biến mất của vật thể.

**6.1. Khung chức năng chuẩn của WebApp (CVAT-inspired)**

WebApp được xây dựng chuyên biệt cho nghiệp vụ gán nhãn cuboid 3D trên chuỗi LiDAR. Khung chức năng cơ bản tham chiếu tài liệu 3D Object Annotation và 3D Task Workspace của CVAT [2][3], gồm góc nhìn phối cảnh, các góc chiếu trực giao, công cụ tạo/chỉnh sửa cuboid, quản lý track và ảnh camera liên quan có projection (CVAT v2.84.0 trở lên [5]). Nhóm không đặt mục tiêu sao chép toàn bộ CVAT; chỉ triển khai các chức năng cần thiết để thực hiện cùng nhiệm vụ gán nhãn và bảo đảm benchmark công bằng.

| Module | Khung chức năng chuẩn cần triển khai (MVP) |
|---|---|
| Data & Scene Management | Nạp chuỗi point cloud, sáu ảnh RGB, timestamp, ego-pose, intrinsics/extrinsics; chọn scene/frame, kiểm tra liên kết dữ liệu. |
| 3D Perspective Viewer | Hiển thị point cloud và cuboid 3D; xoay góc nhìn, pan, zoom, chọn vật thể; điều chỉnh kích thước điểm và khả năng hiển thị nhãn. |
| Orthographic Views | Góc nhìn Top (BEV), Front và Side tập trung vào cuboid được chọn; đồng bộ thay đổi hình học với khung nhìn 3D. |
| Camera RGB & Projection | Sáu kênh RGB, overlay cuboid 3D trên ảnh 2D có hiệu chuẩn, đồng bộ lựa chọn và chỉnh sửa, zoom ảnh, xử lý ngoài FOV hoặc thiếu metadata; mục 3.4. |
| Cuboid Editor | Tạo, chọn, sửa, xóa cuboid; đặt lại tâm, tịnh tiến, xoay hướng và thay đổi kích thước bằng thao tác kéo hoặc nhập thông số. |
| Objects & Tracks | Track Mode bắt buộc: danh sách track độc lập với frame, Persistent Track ID, lớp, lọc/chọn track, danh sách keyframe, thêm/sửa/xóa mốc, End Track/Outside; quản lý độc lập theo mục 3.0. |
| Automatic Track Preview | Tất cả track hợp lệ tự hiển thị tại frame đang xem, kể cả chưa chọn hoặc ngoài vùng ngoại suy; ưu tiên nhãn hiện có, không lưu Preview như nhãn chính thức. |
| Frame Navigation & Timeline | Previous/Next Frame, Previous/Next Keyframe, Jump to Frame/Keyframe; timeline theo Track ID; giữ track đang chọn khi điều hướng, kể cả ở frame chưa có nhãn. |
| Save & Export | Lưu/khôi phục tiến độ gán nhãn, kiểm tra độ đầy đủ và xuất nhãn theo schema thống nhất phục vụ benchmark. |

Các module trên là điều kiện cần để WebApp có thể được sử dụng như một công cụ annotation độc lập. Không xem các tính năng phổ biến của CVAT như góc nhìn trực giao, ảnh RGB/projection, hiển thị track khi chuyển frame, nhảy frame hay nội suy track là đóng góp mới của đồ án.

**6.2. Nhóm chức năng cải tiến của đồ án**

| Chức năng | Hành vi đề xuất |
|---|---|
| Keyframe-first | Chỉ nội suy và ngoại suy hàng loạt khi cùng Object ID có ít nhất hai keyframe do người dùng xác nhận. |
| Ego-compensated Preview | Bù ego-pose cho Preview của mọi track hợp lệ; giữ ID và kích thước, cho phép đặt lại tâm nhanh. Không tự theo dõi vật thể đang di chuyển. |
| Interpolation | Nội suy hình học giữa các keyframe trong hệ tọa độ thế giới theo timestamp; giữ nguyên các mốc đã xác nhận. |
| Bounded Extrapolation | Ngoại suy sau mốc cuối, tối đa bằng khoảng cách chỉ số của hai mốc gần nhất; dừng ở cuối scene/phạm vi tồn tại và thu hồi đề xuất vượt giới hạn. |
| Point Cloud QC | Đếm điểm LiDAR bên trong cuboid, đánh dấu thiếu điểm hoặc giảm số điểm bất thường sau khi tạo/cập nhật nhãn. |
| QC Notification Center | Liệt kê cảnh báo theo frame và Object ID; nhấn để chuyển tới đúng frame, chọn cuboid; cho phép xác nhận đã tiếp nhận và xử lý sau. |
| Benchmark Instrumentation | Ghi nhận thời gian thao tác, chuyển frame, tạo keyframe, chỉnh sửa, xử lý QC và thời gian chờ hệ thống để phân tích hiệu quả nghiệp vụ. |

**6.3. Giao diện WebApp dự kiến**

![Hình 2. Mockup giao diện WebApp gán nhãn LiDAR 3D](webapp_mockup.png)

*Hình 2. Mockup thiết kế của nhóm, tham chiếu cách tổ chức workspace của CVAT; không phải ảnh chụp sản phẩm đã triển khai hoặc dữ liệu nuScenes thực tế. Tọa độ, số điểm QC và point cloud trên hình chỉ có tính minh họa, không phải các số liệu đo lường tương ứng. Mockup cũ chưa vẽ camera panel; bổ sung bắt buộc theo Hình 1 và mục 3.4.*

Giao diện được tổ chức thành các vùng chức năng:

- **Thanh điều hướng:** chọn scene, nhập/chuyển frame, lưu tiến độ và xuất nhãn.
- **Thanh công cụ:** chọn đối tượng, tạo cuboid, di chuyển, xoay, đổi kích thước và xóa nhãn.
- **Workspace trung tâm:** khung nhìn 3D Perspective hiển thị toàn cảnh point cloud và cuboid; Top, Front, Side hỗ trợ căn chỉnh chi tiết. Các góc nhìn này là góc chiếu của dữ liệu 3D, không phải ảnh RGB từ camera vật lý.
- **Camera RGB Panel:** sáu ảnh vật lý của nuScenes, overlay từ cùng cuboid 3D; chọn track trên ảnh, đồng bộ màu/trạng thái và cập nhật khi chỉnh box. Có chế độ xem lưới và phóng to một camera.
- **Object List / Track Manager:** hiển thị tất cả track trong scene, kể cả track mới có một keyframe; chọn track, xem danh sách keyframe, nhảy tới mốc trước/sau, xác nhận kết thúc track. Đây là yêu cầu chức năng bổ sung để triển khai, dù mockup chưa thể hiện riêng khu vực này.
- **Object Details:** hiển thị Track ID, lớp, tâm (x, y, z), kích thước (length, width, height), yaw và thao tác Set Keyframe. Phải phân biệt cuboid đang được chọn với cuboid đã được xác nhận làm keyframe.
- **Timeline:** phân biệt keyframe đã xác nhận, nhãn nội suy, nhãn ngoại suy, frame chưa có nhãn và frame có cảnh báo. Preview của các track hợp lệ chỉ hiển thị ở frame đang xem, không trở thành nhãn trên timeline.
- **QC Notifications:** hiển thị lý do, số điểm, Frame ID và Object ID; hỗ trợ chuyển tới nhãn, Acknowledge (đã tiếp nhận) và đánh dấu đã xử lý. Tiếp nhận cảnh báo không làm thay đổi trạng thái keyframe.

Giao diện tham chiếu thực tế: [CVAT – 3D Task Workspace](https://docs.cvat.ai/docs/annotation/annotation-editor/3d-task-workspace/) (hình sơ đồ workspace trong tài liệu chính thức).

**6.4. Luồng xử lý tích hợp trong WebApp**

```mermaid
flowchart TD
    A[Nap scene va metadata] --> B[Tao Track ID va keyframe dau tien]
    B --> C[Jump toi frame dich, giu Track ID]
    C --> D[Hien thi tat ca track hop le va projection RGB]
    D --> E[Can chinh va xac nhan keyframe cua track chon]
    E --> F{Track nay du 2 keyframe?}
    F -->|Chua| C
    F -->|Du| G[Noi suy va ngoai suy co gioi han]
    G --> H[QC dem diem LiDAR]
    H --> I{Co canh bao?}
    I -->|Co| J[Notification Center]
    J --> K[Jump toi frame va object]
    K --> L[Xac nhan da tiep nhan]
    L --> M{Can sua nhan?}
    M -->|Co| E
    M -->|Khong| N[Nghiem thu]
    I -->|Khong| N
    N --> O{Nhan day du va dat tieu chuan?}
    O -->|Chua| C
    O -->|Dat| P[Luu va xuat nhan]
```

*Hình 3. Luồng nghiệp vụ từ khởi tạo đến nghiệm thu. QC hỗ trợ ưu tiên kiểm tra; không có cảnh báo không đồng nghĩa với nhãn đã chính xác. Việc tiếp nhận thông báo không bắt buộc sửa ngay; người dùng có thể quay lại xử lý trước khi nghiệm thu.*

**6.5. Tiêu chí nghiệm thu chức năng và giới hạn phạm vi**

- Các góc nhìn 3D, Top, Front, Side và projection trên sáu ảnh RGB phản ánh nhất quán trạng thái hình học của cùng cuboid sau chỉnh sửa; Track ID được giữ đúng khi chuyển frame. Camera ngoài FOV/thiếu metadata không tạo overlay giả.
- Track ID và danh sách keyframe tồn tại độc lập với frame đang xem; hai track mỗi track một mốc không được kích hoạt lan truyền. Thêm/sửa/xóa mốc, lưu/khôi phục và export phải giữ đúng ID, không ảnh hưởng track khác (xem mục 6.6).
- Khi mới có một keyframe, nhảy tới frame chưa có nhãn tự hiển thị Preview của tất cả track hợp lệ, kể cả chưa chọn hoặc ngoài giới hạn ngoại suy; không ghi nhãn hàng loạt. Kiểm thử biến đổi tọa độ, projection và xử lý thiếu metadata theo mục 3.1–3.4.
- Khi có đủ hai keyframe, timeline thể hiện đúng vùng nội suy và ngoại suy; không ghi đè keyframe đã xác nhận hoặc tự kéo dài từ nhãn dự đoán.
- Nhấn cảnh báo QC chuyển đúng frame và Object ID; việc tiếp nhận, xử lý cảnh báo và xác nhận keyframe là ba hành động độc lập.
- Lưu và xuất được kết quả theo từng frame, không xuất Preview chưa xác nhận; ghi nhận chỉ số benchmark trên cùng tiêu chuẩn nghiệm thu với CVAT.

**Future Work:** Smart Jump dựa trên 3D Single Object Tracking (3D SOT), tự định vị lại vật thể đang chuyển động khi nhảy frame xa và tự động focus vào vị trí tìm được. Đây là hướng mở rộng để giảm thời gian tìm vật thể và tạo keyframe thứ hai, không thuộc MVP hoặc benchmark bắt buộc hiện tại. Các góc chiếu trực giao của cuboid đã chọn vẫn thuộc chức năng chuẩn; việc tự tìm lại vật thể và tự focus sau tracking không thuộc phạm vi cốt lõi. Sáu ảnh RGB và projection LiDAR–camera đã thuộc MVP; chỉ tự định vị bằng tracking, bù chuyển động vật thể giữa các timestamp cảm biến và tự động nhận diện là hướng mở rộng.

**6.6. Checklist bàn giao proposal và rà soát codebase trước khi chia task**

Phần này dành cho người tiếp nhận proposal để đối chiếu codebase và lập backlog. Đây là yêu cầu thiết kế, chưa phải kết quả kiểm tra codebase. Với mỗi hạng mục, ghi nhận module/file hiện có, mức độ đáp ứng (đã có / một phần / chưa có), phần cần sửa, phụ thuộc, người phụ trách và tiêu chí nghiệm thu. Ưu tiên thống nhất data contract và Track Management trước khi triển khai lan truyền và QC.

| Mã | Hạng mục cần rà soát/chia task | Phụ thuộc |
|---|---|---|
| T01 | Dataset loader LiDAR + 6 RGB, liên kết sample/frame, timestamp/ego-pose riêng, intrinsics/extrinsics và quy ước tọa độ | — |
| T02 | Track data model, persistent ID, CRUD track/keyframe, phạm vi tồn tại, lưu/khôi phục | T01 (định danh frame/scene) |
| T03 | Viewer 3D, BEV/Front/Side, cuboid editor; Object List, timeline, nhảy frame/keyframe; camera panel 6 RGB, đồng bộ lựa chọn và overlay | T01, T02 |
| T04 | Biến đổi ego-pose, Automatic Track Preview cho mọi track hợp lệ; xác nhận mốc cùng track | T01–T03 |
| T04P | Projection 3D-to-2D: transform LiDAR/global sang camera từng timestamp, intrinsics, clipping/FOV; cập nhật overlay khi frame/cuboid đổi | T01, T03, T04 (quy ước transform) |
| T05 | Nội suy, ngoại suy giới hạn và cập nhật khi thêm/sửa/xóa mốc hoặc thay đổi điểm kết thúc; tính riêng từng track | T02, T04 |
| T06 | QC đếm điểm trong cuboid, Notification Center, jump đúng track/frame, tiếp nhận và xử lý; cập nhật cảnh báo khi nhãn thay đổi | T02, T03, T05 |
| T07 | Save/Export, schema đối chứng, kiểm tra ID và độ đầy đủ; ghi log thao tác và thời gian benchmark | T02–T06, T04P |
| T08 | Kiểm thử tích hợp, kiểm tra phiên bản/cấu hình CVAT và projection 6 camera, chạy benchmark các nhóm tình huống ở mục 7 | T01–T07, T04P |

Các mã task và phụ thuộc trên là đề xuất phân rã theo nghiệp vụ; có thể triển khai song song khi các interface đã thống nhất. Không mặc định codebase thiếu các chức năng này hoặc gán sẵn công nghệ/nhân sự khi chưa rà soát.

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

### 7. Kế hoạch benchmark và đánh giá

**Câu hỏi nghiên cứu:** Với cùng dữ liệu, cùng yêu cầu gán nhãn và cùng tiêu chuẩn chất lượng đầu ra, WebApp đề xuất có giúp annotator hoàn thành công việc nhanh hơn và giảm thao tác thủ công so với CVAT hay không?

**7.1. Thiết kế thực nghiệm**

- Sử dụng CVAT ở chế độ gán nhãn 3D/track làm baseline chính. Tài liệu CVAT [2] đã hướng dẫn nhảy nhiều frame rồi chỉnh cuboid; không giả định CVAT bắt buộc đi từng frame. Cố định phiên bản và cấu hình; chọn CVAT từ v2.84.0 trở lên có hỗ trợ calibrated related images và projection [5]. Kiểm tra trực tiếp hành vi chuyển frame, hệ tọa độ và khả năng import/hiển thị đủ sáu camera trên phiên bản triển khai trước khi thử nghiệm.
- Xác nhận cả hai công cụ có đủ khung chức năng gán nhãn tương đương cho task (mục 6.1); CVAT được sử dụng với các tính năng sẵn có của phiên bản đã chọn, không cố ý hạn chế thao tác. CVAT là baseline công cụ, còn nhãn tham chiếu nuScenes là cơ sở đánh giá hình học.
- Hai công cụ sử dụng cùng dữ liệu LiDAR, sáu ảnh RGB tương ứng, calibration, tập frame, vật thể, thông tin đầu vào tương đương và yêu cầu nghiệm thu. Ưu tiên các frame có nhãn tham chiếu nuScenes trong giai đoạn đầu. Nhãn tham chiếu chỉ dùng để đánh giá, không cung cấp cho annotator hoặc thuật toán tại các frame cần gán nhãn. Nếu CVAT không nạp được sáu ảnh đã hiệu chuẩn, phải sửa khâu chuyển đổi hoặc báo cáo rõ điều kiện không tương đương; không dùng thử nghiệm thiếu parity để kết luận công cụ nhanh hơn.
- Cho annotator làm quen với cả hai công cụ, hoán đổi thứ tự thực hiện giữa các lượt/người tham gia để hạn chế ảnh hưởng học trước và ghi nhớ dữ liệu. Ghi nhận kết quả theo từng task, annotator và nhóm tình huống.

**7.2. Nhóm tình huống thử nghiệm**

| Tình huống | Rủi ro cần đánh giá |
|---|---|
| Vật thể đứng yên, ego di chuyển | Sai vị trí tương đối nếu không bù ego-pose. |
| Xe chuyển động đều | Khả năng giảm thao tác trong điều kiện cơ bản. |
| Xe quay hướng nhanh, cua gắt, đổi làn | Sai tâm và yaw do quỹ đạo phi tuyến. |
| Xe bất chợt tăng tốc | Ngoại suy theo vận tốc cũ bị tụt lại. |
| Xe bất chợt giảm tốc, phanh hoặc dừng | Ngoại suy vượt quá vị trí thật. |
| Xe tăng/giảm tốc kết hợp đổi hướng | Sai lệch đồng thời vị trí và hướng; cần thêm mốc. |
| Vật thể xa hoặc bị che khuất | Ít điểm LiDAR, nguy cơ cảnh báo nhầm hoặc bỏ sót lỗi. |

**7.3. Chỉ số đánh giá**

| Nhóm chỉ số | Nội dung đo lường |
|---|---|
| Hiệu suất thao tác | Tổng thời gian (gồm tạo mốc thứ hai, kiểm tra, chỉnh sửa, QC); số keyframe, lần chuyển frame, lần chỉnh sửa, thao tác tay và thời gian đối chiếu qua camera; tính cả thời gian chờ render/overlay. |
| Chất lượng nhãn | BEV IoU, 3D IoU, sai lệch tâm, sai lệch yaw, tính liên tục ID và độ đầy đủ nhãn theo phạm vi tồn tại. |
| Hiệu quả QC | Tỷ lệ phát hiện nhãn cần sửa, tỷ lệ cảnh báo nhầm, tỷ lệ bỏ sót và thời gian xử lý cảnh báo. |

Tiêu chuẩn nghiệm thu và ngưỡng đánh giá được xác định trước khi benchmark. Chỉ kết luận tiết kiệm thời gian nếu chất lượng và độ đầy đủ đầu ra đáp ứng cùng tiêu chuẩn. Thử nghiệm bổ sung bật/tắt Preview bù ego-pose (đo thời gian và độ lệch trước khi xác nhận mốc thứ hai), QC hoặc giới hạn ngoại suy để xác định đóng góp của từng chức năng.

### 8. Giá trị kỳ vọng và hướng triển khai

Giải pháp kỳ vọng giảm thao tác lặp lại và chuyển trọng tâm công việc từ kiểm tra tuần tự mọi frame sang xử lý keyframe, đoạn chuyển động và cảnh báo cần lưu tâm. Giá trị của đồ án nằm ở sự tích hợp giữa bù chuyển động ego, nội suy, ngoại suy có giới hạn, QC chủ động và quy trình tương tác với annotator.

Các giai đoạn triển khai dự kiến: (1) chuẩn hóa dữ liệu và khảo sát CVAT; (2) xây dựng trình gán nhãn, quản lý Track ID, Automatic Track Preview, sáu camera RGB với projection và thuật toán lan truyền; (3) tích hợp QC, thông báo và ghi nhận thao tác; (4) thực hiện benchmark đối chứng, phân tích tình huống khó và hoàn thiện báo cáo.

**Kết luận:** Đồ án hướng đến cải thiện hiệu quả gán nhãn cuboid 3D trên dữ liệu tuần tự ở cùng tiêu chuẩn chất lượng, thay vì chỉ tối ưu độ chính xác của một thuật toán nội suy. Hiệu quả thực tế, đặc biệt với chuyển động phức tạp, sẽ được kiểm chứng thông qua benchmark với CVAT.

**Tài liệu đối chiếu:** [1] [nuScenes devkit – biến đổi cuboid về hệ tọa độ cảm biến](https://github.com/nutonomy/nuscenes-devkit/blob/master/python-sdk/nuscenes/eval/common/utils.py), hàm `boxes_to_sensor`. [2] [CVAT – 3D object annotation](https://docs.cvat.ai/docs/manual/basics/3d-object-annotation/), phần Tracking with cuboids. [3] [CVAT – 3D Task Workspace](https://docs.cvat.ai/docs/annotation/annotation-editor/3d-task-workspace/), phần Perspective và Projections. [4] [nuScenes – data format](https://www.nuscenes.org/data-format) và [nuScenes tutorial](https://www.nuscenes.org/tutorials/nuscenes_tutorial.html), thông tin sáu kênh camera và calibration. [5] [CVAT release v2.84.0](https://github.com/cvat-ai/cvat/releases/tag/v2.84.0), tính năng projection cuboid lên ảnh 2D đã hiệu chuẩn (#11498).

*Ghi chú v0.6: yêu cầu Automatic Track Preview và projection sáu camera được bổ sung vào MVP; chưa kiểm tra codebase thực tế, các task và acceptance tests là yêu cầu bàn giao. Đây là proposal thiết kế và kế hoạch thực nghiệm, chưa phải báo cáo kết quả. Chi tiết thuật toán, ngưỡng QC, số lượng mẫu và mức cải thiện định lượng sẽ được xác định trong quá trình triển khai và đánh giá.*
