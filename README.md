# Three Seasons: One Summer

> **Một mùa hè. Ba mươi ngày. Ba trái tim.**

[![Play now](https://img.shields.io/badge/%E2%96%B6%20Ch%C6%A1i%20ngay-GitHub%20Pages-2ea44f?style=for-the-badge)](https://anhluong447.github.io/three-season-one-summer/)
[![License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

Một visual novel / dating sim chạy trực tiếp trên trình duyệt: bạn có **30 ngày** của mùa hè để chọn lấy một trong ba cô gái — hoặc mất tất cả.

Toàn bộ trò chơi nằm gọn trong **một file HTML duy nhất** (`index.html`, ~5.4 MB). Không cần cài đặt, không cần mạng, không cần server — mở là chơi.

---

## ▶️ Chơi ngay

### 🎮 [**anhluong447.github.io/three-season-one-summer**](https://anhluong447.github.io/three-season-one-summer/)

Bấm vào là chơi. Không cần tải, không cần cài, không cần mạng sau khi trang đã load.

### Hoặc tải về máy

```bash
git clone https://github.com/anhluong447/three-season-one-summer.git
cd three-season-one-summer
```

Rồi mở `index.html` bằng Chrome / Edge / Firefox. Hết.

## 🎮 Điều khiển

| Phím | Chức năng |
| --- | --- |
| ↑ ↓ ← → / WASD | Di chuyển |
| `E` / `Enter` | Tương tác, xác nhận, qua thoại |
| `Esc` | Menu hệ thống (lưu / tải / cài đặt) |
| Tay cầm | Được hỗ trợ sẵn |

---

## 💛 Ba nhân vật nữ chính

| Nhân vật | Vai trò | Tính cách |
| --- | --- | --- |
| **Mira** | *The Sunny Athlete* | Hướng ngoại, tràn năng lượng, thích trêu, luôn đói, trung thành |
| **Yuki** | *The Quiet Bookworm* | Hướng nội, mọt sách, nói ít nhưng sắc, tinh ý, cú đêm |
| **Rin** | *The Chaotic Rich Girl* | Tiểu thư tsundere, cầu toàn, kiêu, cô đơn thầm kín, game thủ giấu mặt |

Và **Kaito** — không phải nhân vật phụ vô hại. Hắn có kế hoạch riêng, và hắn sẽ hành động.

---

## ✨ Tính năng

- **30 ngày, 4 khung giờ mỗi ngày** (Sáng · Chiều · Tối · Đêm) với thời tiết thay đổi, lịch sinh hoạt riêng của từng NPC.
- **Một mùa hè có hậu quả thật**: ngoài điểm thiện cảm, mỗi cô gái còn có `trust` (tin tưởng), `security` (an tâm) và `resentment` (uất ức). Quà tặng không cứu được mọi thứ.
- **Scars — vết sẹo tình cảm**: lỗi lầm để lại sẹo vĩnh viễn, phải hàn gắn qua nhiều bước (thừa nhận → xin lỗi thật → hiện diện đều đặn).
- **Lời hẹn & lịch (Promises)**: nhận lời, giữ lời, hoặc trễ hẹn. Có cảnh báo trùng lịch, hạn chót, và trừng phạt khi thất hứa.
- **Kaito tự lên kế hoạch**: đối thủ dùng hệ thống chấm điểm hành động, chỉ ra tay khi biết đủ thông tin — nên chuyện kín của bạn cũng có thể bị lộ.
- **Mạng tin đồn**: tin lan theo mạng quan hệ của dân làng; tin sai có thể đập tan bằng bằng chứng, tin thật thì không.
- **Ký ức, nhật ký, album, bộ sưu tập, minigame**, và **9 kết thúc chia sẻ** + kết thúc riêng cho từng nhân vật.
- **Lưu game**: tự động lưu + nhiều ô lưu thủ công.
- **Song ngữ**: tiếng Việt (mặc định) và tiếng Anh, đổi trong Cài đặt.

---

## 🖼️ Kỹ thuật

- HTML5 **Canvas 2D + WebGL**, render nhân vật và cảnh nền bằng code — không có file ảnh ngoài.
- **Data-driven**: 69 file JSON (hội thoại, sự kiện, lịch, kết thúc, chuỗi ký ức…) được biên dịch và nhúng thẳng vào file HTML dưới dạng `window.TS_DATA`.
- Kiến trúc tách lõi logic khỏi phần render, chạy được cả trong môi trường test headless.
- Chơi offline 100%. Tiến trình lưu bằng `localStorage`.

> Repo này chỉ chứa **bản build dist** (`index.html`). Mã nguồn đầy đủ (`js/`, `data/`, `tools/`, `tests/`) không được đẩy lên đây.

---

## ⚠️ Lưu ý nội dung

Trò chơi đề cập đến yêu đương, ghen tuông, đối thủ tình cảm, phản bội và hệ quả tâm lý của những lựa chọn đó. Dành cho người chơi trưởng thành.

---

## 📄 Giấy phép

MIT License — © 2026 Nelir. Xem [LICENSE](LICENSE).

---

<p align="center"><em>Ba mươi ngày rồi sẽ hết. Câu hỏi là bạn dùng chúng thế nào.</em></p>
