# Kế hoạch bổ sung: Bình chọn Cầu thủ chuyên cần

> Trạng thái: Phase 1–3 đã hoàn thành; bốn migration Bình chọn đã áp dụng lên Supabase production. Giao diện triển khai qua GitHub Pages.

> Bổ sung sau Phase 3: admin được xóa đợt đã hủy hoặc đã công bố sau khi xác nhận; đợt đang vận hành không thể xóa. Các migration `202612220005`–`202612220007` đã áp dụng lên Supabase production; giao diện triển khai qua GitHub Pages.

> Điều chỉnh giao diện: sau khi đóng vòng, admin thấy tên và ảnh nhóm đồng dẫn đầu trước khi quyết định mở vòng phụ hoặc công bố đồng giải; số phiếu từng ứng viên vẫn chỉ công khai sau khi công bố. Trên điện thoại, điều khiển đóng vòng/hủy đợt nằm ngay dưới khu vực bỏ phiếu, trước form tạo đợt mới. Hủy đợt chỉ cần xác nhận, không cần nhập lý do; thao tác vẫn được ghi audit. Migration `202612230001` đã áp dụng lên production.

## 1. Mục tiêu và phạm vi

Thêm mục **Bình chọn** vào website Football EC Company. Mỗi đợt bình chọn có tên riêng, danh sách ứng viên do admin chọn từ module **Thành viên**, người tham gia bình chọn là thành viên của đội. Người có số phiếu cao nhất ở vòng quyết định nhận danh hiệu **Cầu thủ chuyên cần**; có thể đồng giải nhất theo quy tắc hòa bên dưới.

Ứng dụng hiện dùng React/Vite trên GitHub Pages, Supabase PostgreSQL và tài khoản Supabase Auth chỉ dành cho admin. Thành viên bình chọn không cần tạo tài khoản admin. Giao diện tiếng Việt, mobile-first, phù hợp phong cách website hiện tại.

## 2. Luồng sử dụng đề xuất

1. Admin tạo đợt bình chọn, nhập tên, chọn những cầu thủ **được nhận phiếu** từ danh sách cầu thủ đang hoạt động. Thành viên không được chọn làm ứng viên vẫn có quyền bỏ phiếu nếu đang hoạt động lúc mở đợt. Danh sách cử tri và ứng viên được chụp tại thời điểm mở đợt để các thay đổi ở module Thành viên không làm thay đổi cuộc bình chọn đang diễn ra.
2. Admin chọn ứng viên và mở đợt. Danh sách ứng viên có avatar, tìm kiếm theo tên hoặc biệt danh; không cần đặt số phiếu mục tiêu. Các thành viên chọn tên trực tiếp khi đang cùng có mặt, để người bị chọn nhầm hoặc bị mạo danh có thể phát hiện và báo admin ngay.
3. Thành viên mở mục Bình chọn, tìm theo tên hoặc biệt danh và chọn đúng hồ sơ của mình. Database nhận tên bằng transaction; mỗi tên chỉ được một phiên nhận trong một đợt. Nếu tên đã được nhận, màn hình báo rõ để thành viên báo admin kiểm tra trực tiếp. Phiên đã nhận được giữ trên trình duyệt để tiếp tục sau khi đóng/mở lại trang.
4. Thành viên xem ứng viên, chọn một người khác bản thân và xác nhận. Admin cũng bình chọn bằng danh tính cầu thủ của mình theo cùng quy tắc, không có phiếu đặc biệt. Sau khi gửi phiếu, giao diện xác nhận đã bình chọn; tải lại trang hoặc đổi thiết bị vẫn không cấp thêm phiếu trong cùng vòng.
5. Trong khi vòng bình chọn mở, trang chỉ hiển thị tiến độ như `đã nhận X/Y phiếu`, không hiển thị số phiếu từng ứng viên hoặc thứ hạng. Admin có thể đóng vòng, mở lại khi chưa công bố kết quả; mọi thao tác quản trị được ghi vào lịch sử.
6. Khi đóng vòng, hệ thống xác định ứng viên dẫn đầu ở phía database. Một người dẫn đầu: admin công bố kết quả. Từ ba người đồng dẫn đầu trở lên: admin xác nhận mở vòng phụ, hệ thống tự lập danh sách chỉ gồm các ứng viên đồng dẫn đầu, những ứng viên còn lại bị loại. **Những người đồng dẫn đầu không được bỏ phiếu ở vòng phụ**; các thành viên đủ điều kiện còn lại được bình chọn tối đa một lần ở vòng đó. Nếu đúng hai người đồng dẫn đầu, admin chọn **bình chọn tiếp** theo cùng cơ chế hoặc **đồng giải nhất** và công bố kết quả. Nếu vòng phụ tiếp tục hòa, lặp lại quy tắc này.
7. Chỉ khi admin công bố kết quả cuối cùng, website mới hiện tổng phiếu và danh hiệu. Đợt đã công bố không mở lại được; các vòng trước vẫn lưu trong lịch sử để xem kết quả sau khi công bố.

## 3. Quy tắc nghiệp vụ

| Tình huống                         | Quy tắc                                                                                                                                                                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ai được nhận phiếu?                | Chỉ cầu thủ được admin đánh dấu là ứng viên trong đợt/vòng hiện tại.                                                                                                                                                                                                  |
| Ai được bỏ phiếu?                  | Cầu thủ đang hoạt động lúc mở đợt, đã được chụp vào danh sách cử tri; không bắt buộc là ứng viên. Admin chỉ được bỏ phiếu nếu cũng là cử tri và nhận danh tính cầu thủ như mọi người.                                                                                 |
| Mỗi người bao nhiêu phiếu?         | **Tối đa một phiếu trong mỗi vòng**. Vòng phụ là vòng mới nên người đủ điều kiện của vòng phụ có một phiếu mới; không được gửi lại phiếu của vòng cũ.                                                                                                                 |
| Tự bình chọn                       | Database từ chối khi `voter_player_id = candidate_player_id`, kể cả gọi API trực tiếp.                                                                                                                                                                                |
| Thoát/mở lại trình duyệt           | Phiếu và lượt đã dùng lưu trên server; phiên trên cùng trình duyệt được giữ để tiếp tục. Nếu mất dữ liệu trình duyệt hoặc đổi thiết bị, không thể tự nhận lại tên; cần admin xác minh trực tiếp và xử lý phiên nhận tên. Phiếu đã gửi không được xóa để cấp lại lượt. |
| Tiến độ tham gia                   | Hiển thị số phiếu đã gửi trên số cử tri đủ điều kiện của vòng; không có mục tiêu do admin thiết lập. Admin đóng vòng thủ công, không tự công bố kết quả.                                                                                                              |
| Kết thúc sớm hoặc thiếu người vote | Admin có thể đóng thủ công, ghi nhận lý do; nếu chưa có phiếu hợp lệ thì không tự phong người thắng.                                                                                                                                                                  |
| Hai người hòa ở vị trí cao nhất    | Admin chọn vòng phụ hoặc đồng giải nhất. Nếu vote tiếp, hai ứng viên hòa không được bỏ phiếu ở vòng phụ. Đồng giải nhất kết thúc và khóa bình chọn.                                                                                                                   |
| Từ ba người hòa ở vị trí cao nhất  | Mở vòng phụ với riêng nhóm đồng dẫn đầu, loại những ứng viên ít phiếu hơn. Những người đồng dẫn đầu không được bỏ phiếu; lặp lại nếu vẫn hòa.                                                                                                                         |
| Không còn cử tri ở vòng phụ        | Không mở vòng không thể có phiếu; khi chỉ còn hai người hòa, admin chọn đồng giải nhất. Nếu còn từ ba người hòa nhưng không còn cử tri, cần quy tắc vận hành được admin chốt trước khi công bố.                                                                       |
| Công bố phiếu                      | Chỉ công khai số phiếu và xếp hạng sau khi admin kết thúc và **công bố** đợt. Trong vòng phụ, chỉ lộ danh sách ứng viên đi tiếp, không lộ số phiếu vòng trước.                                                                                                        |
| Mở lại                             | Chỉ admin được mở lại vòng vừa đóng khi đợt chưa công bố và chưa có vòng phụ bắt đầu. Không sửa/xóa phiếu đã gửi.                                                                                                                                                     |

## 4. Danh tính, ẩn danh và bảo mật

Việc chọn tên diễn ra khi các thành viên cùng có mặt. Mỗi tên được khóa bằng transaction ở database; nếu tên thật đã bị người khác nhận, thành viên đó thấy ngay và báo admin đối chiếu trực tiếp. **Transaction ngăn trùng tên và hai thiết bị nhận tên cùng lúc, nhưng tự nó không chứng minh ai là chủ tên.** Quy trình kiểm tra trực tiếp tại chỗ là biện pháp đối chiếu danh tính được chọn cho đợt bình chọn này; không dùng mã riêng.

- RPC/transaction phía Supabase khóa và ghi nhận cầu thủ được chọn, kiểm tra điều kiện tham gia, trạng thái vòng, số lượt đã dùng, tự vote và ghi phiếu. Dùng ràng buộc duy nhất theo `(election_id, player_id)` cho lượt nhận tên và `(round_id, voter_player_id)` cho lượt gửi phiếu để xử lý đồng thời nhiều tab/thiết bị. Chỉ frontend chặn nút là chưa đủ.
- Khi nhận tên thành công, server cấp token phiên ngẫu nhiên; chỉ bản băm được giữ ở database, trình duyệt giữ token để tiếp tục cùng phiên sau khi tải lại. Không dùng `player_id` hoặc tên làm chứng thực cho lần gửi phiếu tiếp theo. Nếu mất token, admin xác minh tại chỗ trước khi hủy phiên nhận tên cũ và cấp phiên mới; việc này được ghi audit, không xóa phiếu đã gửi và không mở thêm lượt vote trong bất kỳ vòng nào.
- Phiếu lưu ở bảng tách biệt với danh tính cử tri; không lưu cặp `người vote → người được vote` trong dữ liệu có thể truy vấn từ ứng dụng. Giao dịch dùng danh tính để kiểm tra tự vote và tiêu thụ lượt, sau đó ghi phiếu chỉ gắn với vòng/ứng viên. Admin và viewer không được đọc bảng phiếu thô, mã hoặc lượt của người khác qua API; chỉ gọi RPC đúng quyền. Phần tổng hợp công khai chỉ trả về khi đã công bố.
- Đây là **ẩn danh ở mức ứng dụng**, không phải ẩn danh tuyệt đối trước người quản trị hạ tầng: log hệ thống, thời điểm và nhóm có rất ít cử tri vẫn có thể tạo khả năng suy đoán. Không hiển thị thời điểm từng phiếu hay thống kê chi tiết khi vòng còn mở.
- Không có mã riêng, người cố ý chọn tên khác trước chủ tên vẫn có thể chiếm phiên tạm thời hoặc bình chọn trước khi bị phát hiện. Admin cần cho mọi người nhận tên tại chỗ, xử lý tranh chấp ngay và ghi nhận việc hủy/cấp lại phiên. Nếu phiếu mạo danh đã được gửi, không thể tìm và xóa riêng phiếu đó mà vẫn giữ ẩn danh; phương án xử lý là hủy đợt và tổ chức lại, có ghi audit. Cơ chế này không bảo đảm chống mạo danh từ xa. Quyền admin được xác minh ở database qua `is_admin()`; bật RLS, thu hồi quyền ghi trực tiếp vào bảng nhạy cảm, không dùng service-role key trong frontend.

## 5. Dữ liệu và giao diện dự kiến

- Bảng/khái niệm: `vote_elections` (tên, trạng thái, người tạo, thời gian), `vote_eligible_players` (snapshot cử tri đang hoạt động, trạng thái nhận tên, bản băm token phiên), `vote_rounds` (thứ tự, trạng thái), `vote_candidates` (ứng viên từng vòng), `vote_consumptions` (mỗi cử tri một lượt/vòng), `vote_ballots` (ứng viên được chọn, **không** có cột người bỏ phiếu), `vote_admin_events` (mở, đóng, mở lại, tạo vòng phụ, công bố, xử lý tranh chấp danh tính). Các cột `target_votes` đã có trong schema được giữ để tương thích, nhưng giao diện không cho thiết lập mục tiêu.
- Trang `/vote`: danh sách đợt đang mở, tìm và nhận tên/biệt danh, thẻ ứng viên có ảnh đại diện mặc định khi thiếu ảnh, xác nhận trước khi gửi, trạng thái đã bỏ phiếu và kết quả đã công bố. Tìm kiếm phải phân biệt được người trùng tên/biệt danh bằng thông tin hồ sơ phù hợp; báo rõ khi tên đã được nhận để thành viên đối chiếu tại chỗ.
- Trang quản trị trong `/vote`: tạo đợt, tìm và chọn ứng viên kèm avatar, xem danh sách cử tri đang hoạt động, mở/đóng/mở lại, xử lý tranh chấp tên, quyết định khi hòa, công bố, xem lịch sử thao tác. Trên điện thoại ưu tiên thao tác một cột, nút dễ chạm, trạng thái rõ ràng, xác nhận với hành động không thể hoàn tác.
- Có thể cập nhật tiến độ bằng Supabase Realtime hoặc tải lại dữ liệu định kỳ, nhưng luồng bảo mật và ghi phiếu phải hoạt động đúng ngay cả khi kết nối realtime gián đoạn.

## 6. Kế hoạch triển khai theo 3 phase

### Phase 1 — Nền tảng dữ liệu và bảo vệ lá phiếu

**Trạng thái: đã hoàn thành và triển khai production.** Migration `202612220001_player_voting_foundation.sql` cung cấp schema, RPC giao dịch và audit. Bộ pgTAP có 28 kiểm thử riêng cho nền tảng bình chọn.

- Thiết kế migration cho các bảng, snapshot thành viên/ứng viên, trạng thái đợt/vòng, ràng buộc duy nhất và audit admin.
- Xây RPC giao dịch cho tạo/mở/đóng đợt, nhận tên và cấp token phiên, gửi phiếu đúng một lần mỗi vòng; kiểm tra quyền, cấm tự vote, loại ứng viên đồng dẫn đầu khỏi tập cử tri vòng phụ và chặn đọc phiếu thô bằng RLS/grants.
- Kiểm thử database cho hai người cùng nhận một tên, nhiều tab gửi đồng thời, token sai, tự vote, người không đủ điều kiện, người đồng dẫn đầu cố vote ở vòng phụ, admin mở lại trước công bố và không mở lại sau công bố.

**Hoàn thành khi:** Các ràng buộc đúng dưới thao tác đồng thời và API công khai không lộ phiếu/token; migration và test được kiểm tra ở môi trường phù hợp.

### Phase 2 — Giao diện tạo đợt và bỏ phiếu

**Trạng thái: đã hoàn thành và triển khai production.** Trang `/vote` hỗ trợ admin tạo/mở/đóng/mở lại/hủy đợt, chọn ứng viên, đặt lại phiên và xem nhật ký; thành viên nhận tên, bỏ phiếu, tiếp tục sau khi tải lại. Migration `202612220002_vote_read_api.sql` chỉ trả metadata, tiến độ và trạng thái phiên, không trả số phiếu từng ứng viên khi đang bình chọn.

- Thêm mục Bình chọn vào điều hướng; xây giao diện admin tạo đợt, tìm và chọn/bỏ ứng viên, mở/đóng/mở lại, xử lý tranh chấp tên và xem audit.
- Xây luồng thành viên tìm hồ sơ, nhận tên, chọn ứng viên, xác nhận và tiếp tục trên cùng trình duyệt sau khi mở lại; admin dùng luồng bỏ phiếu như thành viên.
- Hoàn thiện trạng thái mobile-first: chưa có đợt, tên đã được nhận, đã dùng phiếu, đợt đóng, mất kết nối, mất phiên trình duyệt; khi vòng đang mở chỉ hiện tiến độ, không hiện số phiếu theo người.

**Hoàn thành khi:** Cử tri đủ điều kiện bỏ phiếu an toàn trên điện thoại và desktop, phiên không reset sau tải lại, admin vận hành được đợt bình chọn đầu tiên.

### Phase 3 — Hòa phiếu, công bố và vận hành

**Trạng thái: đã hoàn thành và triển khai production.** Migration `202612220003_vote_results.sql` tổng hợp người dẫn đầu, mở vòng phụ, lưu người thắng và chỉ trả số phiếu từng ứng viên sau công bố; migration `202612220004_vote_joint_decision.sql` khóa trường hợp gửi lựa chọn đồng giải rỗng. Admin xác nhận mở vòng phụ sau khi đóng vòng để vẫn có thể mở lại vòng vừa đóng nếu thao tác nhầm. Khi từ ba người hòa nhưng không còn cử tri đủ điều kiện, admin có thể chọn công bố đồng giải hoặc hủy đợt; hệ thống không mở vòng không thể có phiếu.

- Xây tổng hợp ở database; sau khi đóng vòng chỉ tính nhóm đồng dẫn đầu và mở vòng phụ theo quy tắc từ ba người hòa, hoặc cho admin chọn vòng phụ/đồng giải nhất khi hai người hòa. Người đồng dẫn đầu không có quyền gửi phiếu trong vòng phụ.
- Khóa thao tác sau công bố; trang kết quả hiển thị số phiếu, người thắng hoặc đồng giải, lịch sử các vòng và thời gian công bố; trước công bố không trả số phiếu qua API công khai.
- Kiểm thử chuỗi nhiều vòng, các trường hợp hòa lặp lại, không có phiếu, thao tác đồng thời khi đóng vòng/công bố và quyền viewer/admin; cập nhật README và quy trình triển khai production.

**Hoàn thành khi:** Một đợt có thể kết thúc theo đủ các nhánh thắng/hòa, kết quả chỉ xuất hiện sau công bố và lịch sử thao tác truy được.

## 7. Các quyết định đã chốt và trường hợp cần xử lý

1. Thành viên nhận tên trực tiếp khi cùng có mặt; database dùng transaction để chỉ một phiên nhận được mỗi tên trong một đợt. Không phát mã xác thực riêng; admin xử lý tranh chấp danh tính tại chỗ.
2. Mỗi thành viên đủ điều kiện được gửi **một phiếu trong mỗi vòng**. Tiến độ hiển thị số phiếu đã gửi trên số người đủ điều kiện; admin chủ động đóng vòng.
3. Mọi ứng viên đang đồng dẫn đầu đều bị loại khỏi danh sách **người bỏ phiếu** ở vòng phụ; họ vẫn là ứng viên nhận phiếu. Các cử tri đủ điều kiện còn lại được một phiếu mới cho vòng phụ.
4. Mặc định chỉ cầu thủ `is_active = true` tại thời điểm mở đợt mới được bỏ phiếu và được chọn làm ứng viên.
5. Nếu vòng phụ không còn cử tri đủ điều kiện, hệ thống không mở vòng mới. Admin có thể công bố đồng giải nhất cho toàn bộ nhóm đồng dẫn đầu hoặc hủy đợt; hành động công bố cần xác nhận và được ghi vào nhật ký.

Sau khi duyệt các điểm này, triển khai lần lượt từng phase và báo cáo kết quả trước khi sang phase tiếp theo.
