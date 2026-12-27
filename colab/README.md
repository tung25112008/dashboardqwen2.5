# Khởi động lại Colab với cùng URL và API key

**Cấu hình chính đã chuyển sang VPS Solare + DuckDNS. Xem [VPS_DUCKDNS.md](VPS_DUCKDNS.md).** Phần bên dưới giữ lại hướng dẫn ngrok dự phòng, không phải đường chính hiện tại.

Notebook đã cấu hình dùng dev domain ngrok cố định của tài khoản:

`https://cussed-celtic-aftermost.ngrok-free.dev`

API Base URL: `https://cussed-celtic-aftermost.ngrok-free.dev/v1`.

Trong Colab → biểu tượng chìa khóa (Secrets), giữ hai mục sau và bật quyền truy cập cho notebook:

- `NGROK_AUTHTOKEN`: authtoken tài khoản ngrok.
- `QWEN_GATEWAY_TOKEN`: khóa gateway đã dùng trên Vercel, không tự tạo khóa ngẫu nhiên ở mỗi lần khởi động.

Các giá trị này không nằm trong GitHub hay mã notebook. Nếu sao chép notebook sang tài khoản khác, cần tự tạo Secrets và dùng domain của tài khoản ngrok đó.

Mỗi phiên mới:

1. Chạy ô kiểm tra GPU, tải model, khởi động model (ô 1–3), chờ READY.
2. Chạy ô cài thư viện và ghi các module metrics/dashboard/gateway như trước.
3. Chạy ô **7b Gateway với khóa cố định từ Colab Secrets**.
4. Chạy ô **7d Ngrok: hostname cố định qua các lần chạy Colab**.
5. Mở dashboard Vercel hoặc gọi API bằng địa chỉ cố định ở trên.

Ô 7d tự tải ngrok nếu runtime chưa có binary, xác minh `/stats` có khóa trả 200 và không khóa trả 401. Traffic inspection được tắt để không lưu nội dung request trong inspector ngrok. Ô này có thể chạy lại: nó tái dùng tunnel hiện có nếu cùng domain và cùng cổng 18081.

Hai file `.py` ở đây là bản sao mã của các ô notebook để xem và khôi phục khi cần. Chúng chạy trong **Colab**, không chạy trên Vercel. Cần module `/content/qwen_harness_gateway.py` và model/gateway dependencies đã cài trước. Với một notebook mới, có thể chép nội dung file vào ô Python tương ứng. `NGROK_DOMAIN` có thể đặt trước khi thực thi file tunnel.

Vercel giữ `COLAB_BASE_URL` ở hostname ngrok này. Không cần đổi biến khi chỉ khởi động lại Colab, miễn là domain ngrok và `QWEN_GATEWAY_TOKEN` không thay đổi. Colab tắt/thu hồi hoặc tunnel dừng thì API vẫn ngừng hoạt động; hostname cố định không giữ runtime luôn bật.

Free ngrok hiện có hạn mức request/băng thông; xem [Free Plan Limits](https://ngrok.com/docs/pricing-limits/free-plan-limits). Dashboard chỉ tự cập nhật mỗi 60 giây khi tab đang mở để giảm số lượt gọi. Hết hạn mức ngrok thì URL vẫn là địa chỉ cũ nhưng dịch vụ có thể trả lỗi đến khi hạn mức được cấp lại.

Để thu hồi khóa gateway cố định: đổi secret `QWEN_GATEWAY_TOKEN`, đổi `COLAB_API_KEY` trên Vercel, dừng gateway cũ rồi khởi động lại và redeploy Vercel. Xóa file khóa trong `/content` không tự xóa Colab Secrets và không thu hồi khóa trong tiến trình đang chạy.
