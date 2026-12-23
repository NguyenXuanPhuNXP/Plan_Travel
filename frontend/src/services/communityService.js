import apiClient from './apiClient';

export function communityImageUrl(source) {
  return source?.startsWith('/uploads/') ? new URL(source, new URL(apiClient.defaults.baseURL, window.location.origin)).href : source;
}

export const communityService = {
  list: (before, filters = {}) => apiClient.get('/community', { params: { ...filters, before } }).then(response => response.data),
  popular: signal => apiClient.get('/community/popular', { signal }).then(response => response.data),
  copy: id => apiClient.post(`/community/${id}/copy`).then(response => response.data),
  get: (id, beforeComment) => apiClient.get(`/community/${id}`, { params: { beforeComment } }).then(response => response.data),
  create: input => apiClient.post('/community', input).then(response => response.data),
  update: (id, input) => apiClient.put(`/community/${id}`, input).then(response => response.data),
  delete: id => apiClient.delete(`/community/${id}`),
  like: (id, liked) => apiClient.request({ method: liked ? 'put' : 'delete', url: `/community/${id}/like` }).then(response => response.data),
  comment: (id, input) => apiClient.post(`/community/${id}/comments`, input).then(response => response.data),
  editComment: (id, commentId, input) => apiClient.put(`/community/${id}/comments/${commentId}`, input).then(response => response.data),
  deleteComment: (id, commentId) => apiClient.delete(`/community/${id}/comments/${commentId}`).then(response => response.data),
  likeComment: (id, commentId, liked) => apiClient.request({ method: liked ? 'put' : 'delete', url: `/community/${id}/comments/${commentId}/like` }).then(response => response.data),
  reportComment: (id, commentId, reason) => apiClient.post(`/community/${id}/comments/${commentId}/report`, { reason }),
  rate: (id, rating) => apiClient.put(`/community/${id}/rating`, { rating }).then(response => response.data),
  removeRating: id => apiClient.delete(`/community/${id}/rating`).then(response => response.data),
};
