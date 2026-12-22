import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import React from '../../frontend/node_modules/react/index.js';
import { renderToStaticMarkup } from '../../frontend/node_modules/react-dom/server.node.js';
import { MemoryRouter } from '../../frontend/node_modules/react-router-dom/dist/index.mjs';
import { createServer } from '../../frontend/node_modules/vite/dist/node/index.js';

test('Community comments expose actions according to authorship, independently of ratings', async () => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../../frontend/', import.meta.url)),
    server: { middlewareMode: true, watch: null, ws: false },
  });
  try {
    const { default: CommunityComments } = await vite.ssrLoadModule('/src/Components/CommunityComments.jsx');
    const { PreferencesProvider } = await vite.ssrLoadModule('/src/context/PreferencesContext.jsx');
    const post = {
      id: '1', author: { id: '9' }, commentCount: 1,
      comments: [{ id: '2', author: { id: '3', name: 'Reader' }, content: 'Good trip', createdAt: '2026-11-15', likeCount: 2 }],
      ratings: [{ author: { id: '3' }, rating: 4 }],
    };
    const render = user => renderToStaticMarkup(React.createElement(PreferencesProvider, null, React.createElement(MemoryRouter, null, React.createElement(CommunityComments, { post, user }))));
    const guest = render(null);
    assert.match(guest, /Good trip/);
    assert.match(guest, /2 lượt thích/);
    assert.doesNotMatch(guest, /4 trên 5 sao|Đính kèm ảnh|Trả lời|Xóa bình luận/);

    const viewer = render({ id: '5' });
    assert.match(viewer, /aria-pressed="false"/);
    assert.match(viewer, /Trả lời/);
    assert.match(viewer, /Báo cáo bình luận/);
    assert.doesNotMatch(viewer, /Xóa bình luận|Sửa bình luận/);

    assert.match(render({ id: '9' }), /Xóa bình luận/);
    assert.doesNotMatch(render({ id: '9' }), /Sửa bình luận/);
    const author = render({ id: '3' });
    assert.match(author, /Sửa bình luận/);
    assert.match(author, /Xóa bình luận/);
    assert.doesNotMatch(author, /Báo cáo bình luận/);
  } finally { await vite.close(); }
});
