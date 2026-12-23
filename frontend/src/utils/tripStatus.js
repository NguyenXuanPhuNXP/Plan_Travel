export const TRIP_STATUS_LABELS = {
  draft: 'Bản nháp',
  generated: 'Sẵn sàng khởi hành',
  completed: 'Đã hoàn thành',
  cancelled: 'Đã hủy'
};

const ENGLISH_TRIP_STATUS_LABELS = {
  draft: 'Draft',
  generated: 'Ready to depart',
  completed: 'Completed',
  cancelled: 'Canceled',
};

export const tripStatusLabel = (status, language) => language === 'en'
  ? ENGLISH_TRIP_STATUS_LABELS[status] || 'Unknown'
  : TRIP_STATUS_LABELS[status] || 'Chưa xác định';
