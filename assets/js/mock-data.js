export const MOCK_ITEMS = [
  { code: 'SP001', name: 'Laptop văn phòng Dell Latitude', quantity: 42, category: 'Máy tính', icon: 'laptop', location: 'Hà Nội' },
  { code: 'SP002', name: 'Màn hình Dell UltraSharp 24”', quantity: 15, category: 'Màn hình', icon: 'monitor', location: 'Hà Nội' },
  { code: 'SP003', name: 'Bàn phím Logitech MX Keys', quantity: 68, category: 'Phụ kiện', icon: 'keyboard', location: 'Đà Nẵng' },
  { code: 'SP004', name: 'Chuột không dây Logitech M331', quantity: 8, category: 'Phụ kiện', icon: 'mouse', location: 'Hà Nội' },
  { code: 'SP005', name: 'Switch mạng TP-Link 24 cổng', quantity: 23, category: 'Thiết bị mạng', icon: 'network', location: 'Đà Nẵng' },
  { code: 'SP006', name: 'Ổ cứng SSD Samsung 1TB', quantity: 36, category: 'Lưu trữ', icon: 'hard-drive', location: 'Hà Nội' },
  { code: 'SP007', name: 'Máy in HP LaserJet Pro', quantity: 0, category: 'Máy in', icon: 'printer', location: 'Đà Nẵng' },
  { code: 'SP008', name: 'Router Wi-Fi TP-Link AX3000', quantity: 19, category: 'Thiết bị mạng', icon: 'router', location: 'Hà Nội' },
  { code: 'SP009', name: 'Laptop Lenovo ThinkPad E14', quantity: 27, category: 'Máy tính', icon: 'laptop', location: 'Đà Nẵng' },
  { code: 'SP010', name: 'Màn hình LG 27” QHD', quantity: 7, category: 'Màn hình', icon: 'monitor', location: 'Hà Nội' },
  { code: 'SP011', name: 'Ổ cứng WD Elements 2TB', quantity: 31, category: 'Lưu trữ', icon: 'hard-drive', location: 'Đà Nẵng' },
  { code: 'SP012', name: 'Tai nghe Logitech H390', quantity: 52, category: 'Phụ kiện', icon: 'headphones', location: 'Hà Nội' },
];

// Fixed illustrative series, never described as measured telemetry.
export const TELEMETRY = {
  cpu: 24, memory: 46, disk: 32,
  resources: [
    { icon: 'cpu', key: 'cpu', label: 'Sử dụng CPU', detail: '4 vCPU · Cấu hình mô phỏng', tone: 'purple', history: [9,14,10,19,15,24,16,22,18,24] },
    { icon: 'memory-stick', key: 'memory', label: 'Bộ nhớ RAM', detail: '1,84 / 4 GB · Mô phỏng', tone: 'cyan', history: [12,15,14,19,18,20,20,24,22,25] },
    { icon: 'hard-drive', key: 'disk', label: 'Dung lượng ổ đĩa', detail: '16 / 50 GB · Mô phỏng', tone: 'blue', history: [9,10,11,12,12,14,14,17,18,19] },
  ],
  traffic: {
    '24h': { labels: ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '24:00'], incoming: [18,22,19,27,24,31,25,30,24,51,35,46,37,57,42,48,35,43,34,39,29,38,29,34,24], outgoing: [8,12,10,14,11,17,12,18,12,23,17,22,16,28,19,23,15,22,14,20,12,18,12,17,10] },
    '7d': { labels: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], incoming: [28,41,35,52,44,31,26], outgoing: [12,20,17,24,21,15,11] },
    '30d': { labels: ['01', '05', '10', '15', '20', '25', '30'], incoming: [21,30,27,34,24,40,35,46,31,44,38,52,41,37,49,42,55,47,38,50,42,36,47,40,33,45,36,29,38,31], outgoing: [11,15,13,17,12,20,17,23,15,22,19,26,20,18,24,21,27,23,19,25,21,18,23,20,16,22,18,14,19,15] },
  },
};

export const DEMO_EVENTS = [
  { icon: 'database', title: 'Truy vấn dữ liệu tồn kho', detail: 'FastAPI → SQLite · Kịch bản mô phỏng', time: '09:42', tone: 'cyan' },
  { icon: 'cloud-upload', title: 'Mô phỏng sao lưu lên S3', detail: 'Dữ liệu mẫu · Chưa thực hiện backup thật', time: '09:30', tone: 'purple' },
  { icon: 'shield-check', title: 'Kiểm tra chính sách bảo mật', detail: 'Checklist đề xuất · Chưa có giám sát', time: '09:15', tone: 'green' },
  { icon: 'server', title: 'Khởi tạo môi trường demo', detail: 'Minh Phát · Hybrid Cloud Lab', time: '09:00', tone: 'blue' },
];

export const ORGANIZATION = { name: 'Công ty Phân phối Thiết bị Minh Phát', employees: 120, offices: ['Hà Nội', 'Đà Nẵng'], departments: ['Ban giám đốc', 'Nhân sự', 'Kế toán', 'Kinh doanh', 'Kho vận', 'IT'] };
