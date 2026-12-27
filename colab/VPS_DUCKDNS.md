# Đường chính: Colab → Solare → DuckDNS

API Base URL: `https://qwen-tung25112008.duckdns.org:26553/v1`

Dashboard: https://dashboardqwen25.vercel.app

OmniRoute vẫn dùng cổng riêng `26062`; relay dùng cổng bổ sung `26553` trong gói Solare hiện tại. HTTPS được cấp/gia hạn bằng Caddy và DNS challenge DuckDNS, không cần cổng 80/443. Giữ phần `:26553` trong URL.

## Mỗi phiên Colab mới

1. Chọn GPU **T4**. Nếu Colab hết quota GPU, chờ được cấp lại; không chạy cấu hình model 128K trên CPU.
2. Chạy các ô GPU, tải/khởi động model và ghi module metrics/gateway như trước, chờ model READY.
3. Chạy **7b Gateway với khóa cố định từ Colab Secrets**.
4. Chạy **7d Tunnel cố định qua VPS và DuckDNS**.
5. Mở dashboard hoặc dùng Base URL ở trên. Ô 7d3 là phép thử chat tùy chọn, mặc định tắt.

Giữ hai Colab Secrets và bật quyền cho notebook:

- `QWEN_GATEWAY_TOKEN`: cùng khóa với `COLAB_API_KEY` trên Vercel.
- `QWEN_VPS_TUNNEL_AUTH`: xác thực riêng để mở reverse tunnel về VPS.

File `start_vps_tunnel.py` là mã ô 7d, chạy trong Colab. Nó tải Chisel 1.13.1, xác minh checksum, kiểm tra chứng chỉ HTTPS và pin fingerprint công khai của server. Cần gateway 7b đã chạy. Không có giá trị secret trong repo.

Server chỉ cho mở một reverse listener tại `127.0.0.1:18083`, không cấp SOCKS hoặc chuyển tiếp tùy ý vào mạng VPS. Gateway vẫn yêu cầu khóa API. Ô 7d xác minh thống kê có khóa trả 200, không khóa trả 401.

## Hoạt động và giới hạn

- VPS chỉ chạy HTTPS/relay, model vẫn chạy trên Colab. VPS restart sẽ tự chạy relay cùng OmniRoute.
- Colab ngừng thì API model ngừng, dù tên miền và relay VPS vẫn còn. Hết quota GPU không thể được khắc phục bằng đổi tunnel.
- Đường chính không đi qua ngrok nên không dùng hạn mức ngrok 20.000 request/1 GB. Vẫn chịu tài nguyên, băng thông và chính sách của Solare, Colab, DuckDNS.
- Nếu chuyển VPS sang IP/cổng khác, cần cập nhật DNS/cấu hình. Nếu tạo lại private key Chisel, cập nhật fingerprint trong ô 7d.
- Ô 7e dừng tunnel/gateway của runtime và giữ Secrets. Đổi khóa gateway cần cập nhật cả secret và Vercel, rồi khởi động lại gateway/redeploy.

Các file ngrok cũ vẫn được giữ làm phương án dự phòng. Không đưa token DuckDNS, `private.json`, private key hoặc bản sao tệp khởi động có mật khẩu lên GitHub.
