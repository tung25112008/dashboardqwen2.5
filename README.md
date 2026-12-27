# Qwen Observatory — Dashboard Node.js cho Colab

Trang web riêng để xem token, cache và lịch sử từ **gateway Colab đã có `qwen_metrics.py`**. Chạy trên Vercel hoặc Render độc lập với OmniRoute. Không cần cài Python, không có thư viện npm bên ngoài.

## Triển khai lên Vercel

1. Import repo GitHub này vào Vercel, chọn Framework Preset **Other**, Root Directory để trống.
2. Repo đã có `vercel.json`: Build Command `npm run check`, Output Directory `public`, API Node.js gom trong `api/index.mjs`. Không chạy `npm start` làm Build Command.
3. Thêm đủ bốn biến **Environment Variables**, chọn môi trường Production (và Preview nếu cần):

   | Biến | Nội dung |
   |---|---|
   | `COLAB_BASE_URL` | Link HTTPS tunnel gateway Colab đang hoạt động |
   | `COLAB_API_KEY` | Khóa gateway Colab |
   | `DASHBOARD_PASSWORD` | Mật khẩu dashboard, ít nhất 12 ký tự |
   | `SESSION_SECRET` | Chuỗi ngẫu nhiên riêng, ít nhất 32 ký tự |

4. Deploy. Mở trang và đăng nhập bằng mật khẩu dashboard. Khóa Colab không được đưa vào GitHub hay biến có tiền tố `NEXT_PUBLIC_`.
5. Khi URL hoặc khóa Colab thay đổi, sửa Environment Variables rồi **Redeploy** để deployment mới nhận giá trị.

Phiên đăng nhập được ký bằng cùng `SESSION_SECRET` nên dùng được giữa các instance. Cache 5 giây và giới hạn thử mật khẩu trong RAM chỉ có tác dụng **trên từng instance**, không phải giới hạn toàn hệ thống khi Vercel mở rộng. Đặt mật khẩu ngẫu nhiên dài; nếu mở dashboard cho nhiều người, bổ sung giới hạn ở lớp firewall hoặc kho dữ liệu dùng chung. Vercel không tự giữ lịch sử sau khi Colab mất dữ liệu.

Tham khảo [Vercel Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js). Phần dưới vẫn giữ hướng dẫn Render nếu muốn đổi nơi chạy.

## Triển khai nhanh lên Render

1. Giải nén gói này. Tạo một repository GitHub riêng, đưa **nội dung bên trong thư mục `colab-web-dashboard`** lên gốc repo. Gốc repo cần có `package.json`, `package-lock.json`, `server.mjs`, `public/`, `lib/` và `render.yaml`.
2. Trên Render chọn **New → Web Service**, kết nối repo đó.
3. Điền:

   | Ô trên Render | Giá trị |
   |---|---|
   | Language | Node |
   | Root Directory | Để trống nếu đã đưa các file lên gốc repo |
   | Build Command | `npm ci --omit=dev` |
   | Start Command | `npm start` |
   | Instance Type | Free để thử nghiệm |
   | Health Check Path | `/healthz` |

4. Trong **Environment**, thêm các biến dưới đây. Giá trị mẫu không phải khóa dùng thật:

   | Biến | Cần điền gì |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `COLAB_BASE_URL` | Link HTTPS công khai của gateway Colab, ví dụ `https://abc.trycloudflare.com` |
   | `COLAB_API_KEY` | Khóa gateway đang dùng để gọi API Colab |
   | `DASHBOARD_PASSWORD` | Mật khẩu riêng tự đặt, ít nhất 12 ký tự, để đăng nhập trang thống kê |
   | `SESSION_SECRET` | Chuỗi ngẫu nhiên ít nhất 32 ký tự; dùng để ký phiên đăng nhập |

5. Bấm **Deploy Web Service**. Khi Render báo Live, mở link `https://TEN-DICH-VU.onrender.com`, đăng nhập bằng `DASHBOARD_PASSWORD`.

Nếu triển khai bằng **New → Blueprint** thay cho Web Service, file `render.yaml` đã điền sẵn lệnh và tự sinh `SESSION_SECRET`; bn chỉ cần nhập URL, khóa Colab và mật khẩu dashboard. Repo phải đặt các file ở gốc như bước 1.

Để tự sinh chuỗi ngẫu nhiên trên máy có Node.js:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Không đưa `.env` chứa khóa thật lên GitHub. Không cần nhập khóa Colab vào trình duyệt dashboard.

## Nối với notebook Colab hiện tại

Đường chính hiện dùng **VPS Solare + DuckDNS**, không đi qua ngrok. Xem [hướng dẫn khởi động lại Colab](colab/VPS_DUCKDNS.md). Khóa gateway và xác thực tunnel đọc từ Colab Secrets, không nhúng trong mã. Hết quota GPU Colab thì model vẫn ngừng, dù relay VPS và dashboard còn hoạt động.

Luồng số liệu:

```text
Ứng dụng / OmniRoute → gateway Colab → llama-server / model
                            │
                  qwen_usage.sqlite3 → GET /stats
                                            ↑
Trình duyệt → dashboard Node.js trên Render ─┘
```

- Trong notebook, chạy model, các ô ghi `qwen_metrics.py`, `qwen_dashboard.py`, `qwen_harness_gateway.py`, rồi bật gateway và tunnel như trước. Model có thể giữ context 128K; dashboard không đổi cấu hình model.
- Lấy **link tunnel của gateway**, không phải link trang notebook, `localhost`, hay URL của OmniRoute. Chấp nhận cả link có `/v1` hoặc `/stats` ở cuối; server tự chuẩn hóa thành endpoint thống kê `/stats`.
- Mở Files trong Colab và tự xem `/content/qwen_harness_token.txt` để lấy khóa gateway. Nhập vào **Environment của Render**, không dán vào output notebook hay gửi vào chat.
- Nếu vừa ghi lại module gateway mà tiến trình gateway cũ còn chạy, dừng/khởi động lại **gateway** để nó nạp mã mới. Không cần khởi động lại model chỉ để mở dashboard.
- Khi Colab/tunnel tạo URL mới, sửa `COLAB_BASE_URL` trên Render rồi lưu và triển khai lại. Nếu khóa đổi thì cập nhật `COLAB_API_KEY` tương tự.
- Ô Chat tích hợp trong notebook được ghi với nguồn `chat`; yêu cầu đi qua gateway được ghi với nguồn `api`.
- Chọn “API / OmniRoute” chỉ thấy lưu lượng OmniRoute **nếu OmniRoute thực sự gọi gateway Colab đó**. Không tự thu thập các provider khác trong OmniRoute hoặc request gọi thẳng llama-server cổng 18080.

Dashboard chỉ gọi endpoint `/stats`, không gửi câu hỏi cho model, không đổi OmniRoute và không làm tăng token suy luận. Không cần bật CORS trên Colab vì Render gọi Colab từ phía server.

## Có những gì

- Đăng nhập bằng mật khẩu riêng; cookie HttpOnly, SameSite Strict, Secure trên Render; phiên 8 giờ.
- Token vào, token ra, tổng token, số yêu cầu, lỗi/ngắt, streaming và latency trung bình.
- Biểu đồ token/yêu cầu; khung 1 giờ, 6 giờ, 24 giờ, 7 ngày; lọc tất cả / API / Chat.
- Tỷ lệ lượt cache hit; tỷ lệ token tái dùng; token đọc cache; đầu vào chưa cache khi có đủ dữ liệu.
- Tổng hợp theo model và tìm/lọc các yêu cầu gần nhất.
- Sáng/tối, bố cục điện thoại, xuất JSON số liệu đang xem và CSV các dòng lịch sử đã lọc.
- Làm mới 60 giây khi trang đang hiển thị; ngừng tự làm mới khi tab bị ẩn hoặc bỏ chọn. Backend gộp các lượt lấy đồng thời và cache kết quả 5 giây.
- Khi Colab mất kết nối, hiển thị cảnh báo. Nếu tab đã có số liệu, giữ bản cũ và ghi rõ chưa cập nhật; nếu chưa có thì hiển thị trống.

Mật khẩu dashboard cho phép xem thống kê chung của nguồn. Bản này **không chia quyền thống kê theo từng API key/người dùng**. Không trả khóa Colab, prompt hay nội dung trả lời về trình duyệt.

## Hiểu đúng số liệu

| Mục | Cách hiểu |
|---|---|
| Token vào | Đã bao gồm token đọc lại từ cache |
| Tổng token | Token vào + token ra; không cộng cache thêm lần nữa |
| Tỷ lệ lượt cache hit | Lượt có `cached_tokens > 0` / lượt được nguồn báo thông tin cache |
| Tỷ lệ tái dùng token | Token cache / token vào của các lượt có thông tin cache |
| “—” | Chưa có số liệu / không đủ dữ liệu để tính; không coi là 0 |
| Dấu `*` | Tổng một phần, chỉ cộng các token đã được báo; xem độ bao phủ bên cạnh |
| Đầu vào chưa cache | Chỉ tính khi mọi lượt trong khung có đủ thông tin đầu vào/cache |
| Cache write | Gateway hiện không cung cấp; không tự điền số 0 |
| Lỗi / ngắt | Gồm HTTP lỗi và các lượt không hoàn tất thành công theo gateway |
| Latency | Thời gian hoàn tất yêu cầu thành công, không phải thời gian đến token đầu tiên hay token/giây |

Backend hiện giữ tối đa **7 ngày hoặc 50.000 lượt**, dọn khi ghi. Endpoint thống kê hiện chỉ trả **15 lượt gần nhất**, nên các bộ lọc và CSV lịch sử áp dụng trong những lượt đó, không phải toàn bộ database. Tổng quan, biểu đồ và thống kê model lấy tổng hợp đầy đủ trong khung được nguồn trả về.

## Chi phí tham chiếu — không phải hóa đơn

Mặc định phần tiền để “—”, không đoán giá, số dư hay gói tài khoản. Nếu muốn tính theo bảng giá của bn, điền **đủ cả ba** biến môi trường, đơn vị **USD / 1 triệu token**:

```env
PRICE_INPUT_PER_M=0.30
PRICE_CACHED_INPUT_PER_M=0.075
PRICE_OUTPUT_PER_M=0.90
```

Các số trên chỉ là **ví dụ**, không phải giá Qwen, Colab hay nhà cung cấp nào. Bảng giá này áp dụng mọi model trong nguồn. Để trống cả ba biến nếu không muốn tính tiền. Đặt cả ba bằng `0` nếu chủ động muốn ghi nhận giá tham chiếu bằng 0.

```text
Ước tính = [(token vào − token cache) × giá vào
          + token cache × giá cache
          + token ra × giá ra] / 1.000.000
Chênh lệch cache = token cache × (giá vào − giá cache) / 1.000.000
```

Nếu giá cache cao hơn giá thường, chênh lệch có thể âm. Thiếu usage cần thiết sẽ không tính chi phí đầy đủ. Đây không bao gồm GPU, VPS, phí Render, thuế hoặc gói dịch vụ; không phải tiền thực tế bị trừ.

## Lưu dữ liệu và giới hạn Render

Ứng dụng này chỉ đọc và tạm giữ kết quả 5 giây, không tạo database trên Render. Lịch sử thật vẫn nằm trong `/content/qwen_usage.sqlite3` ở Colab. Nếu Colab bị thu hồi/xóa runtime, lịch sử đó có thể mất. Xuất JSON để tự giữ bản chụp số liệu; xuất CSV chỉ chứa các lượt gần nhất.

Render Free có thể ngủ khi 15 phút không có lưu lượng vào; lần mở tiếp theo có thể chờ khoảng một phút. Filesystem Free không giữ thay đổi qua restart/redeploy. Dashboard không có tác vụ nền để cố giữ Render hay Colab thức. Muốn giữ lịch sử dài hạn cần bổ sung kho dữ liệu bền vững.

Nguồn chính thức: [Render Node.js](https://render.com/docs/deploy-node-express-app), [Render Free](https://render.com/docs/free), [Node version](https://render.com/docs/node-version).

## Chạy trên máy cá nhân

Node.js 22.14+ (khuyến nghị nhánh 22 được cập nhật). Sao chép `.env.example` thành `.env`, điền giá trị thật, rồi:

```sh
npm ci
npm start
```

Mở `http://localhost:3000`. Không bật `COOKIE_SECURE=true` khi chỉ chạy HTTP localhost; Render tự bật cờ Secure. Cổng trên Render lấy từ biến `PORT` do Render cấp và bind `0.0.0.0`.

```sh
npm run check
npm test
```

Đã kiểm tra syntax và 7 nhóm kiểm thử: cấu hình; chữ ký/hết hạn phiên; bỏ trường lạ/không lộ khóa; số liệu thiếu so với 0; công thức chi phí/độ bao phủ; đăng nhập và bộ lọc; cache/gộp request; nguồn lỗi/401/JSON sai/response quá lớn; hạn chế thử mật khẩu. Kiểm tra trình duyệt riêng với dữ liệu giả lập: đăng nhập, biểu đồ, lọc lịch sử, giao diện desktop/điện thoại. Không dùng dữ liệu minh họa làm số liệu thật của Colab.

## Nếu có lỗi

| Hiện tượng | Cần kiểm tra |
|---|---|
| Build báo không tìm thấy `package.json` | Đưa nội dung thư mục vào gốc repo hoặc điền đúng Root Directory |
| Log báo thiếu biến | Thêm đủ 4 biến bắt buộc; mật khẩu ≥12 ký tự, SESSION_SECRET ≥32 ký tự |
| Gateway từ chối khóa | `COLAB_API_KEY` có đúng khóa đang chạy trong Colab không? Có thừa dấu nháy không? |
| Colab mất kết nối | Runtime, gateway, cloudflared và URL tunnel hiện tại |
| Sai định dạng thống kê | Đang trỏ nhầm llama-server/OmniRoute hoặc gateway chưa có phiên bản dashboard |
| Tổng số không tăng | Request có đi qua đúng gateway không? Usage chỉ ghi khi lượt hoàn tất/lỗi/ngắt |
| Không có cache | Backend cần trả trường cache; “—” không đồng nghĩa cache không hoạt động |
| Đổi URL/key rồi vẫn lỗi | Lưu Environment và đợi Render triển khai lại |

Giới hạn đăng nhập: 12 lần thử/phút cho toàn dịch vụ, phù hợp dashboard riêng. Đổi mật khẩu cần đổi cả `SESSION_SECRET` để hủy các phiên đã đăng nhập. HTTPS do Render cung cấp; không nhúng khóa vào mã frontend.
