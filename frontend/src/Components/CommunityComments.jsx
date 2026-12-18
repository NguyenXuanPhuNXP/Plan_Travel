import { usePreferences } from '../context/PreferencesContext';
import { useState } from 'react';
import { Ellipsis, Flag, ImagePlus, Pencil, ThumbsUp, Trash2 } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { communityImageUrl, communityService } from '../services/communityService';
import { prepareTripPhotos } from '../utils/tripPhotos';
import { useClearDraft, useDraft } from '../hooks/useDraft';

const date = value => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

function CommentForm({ postId, form, disabled, onSave, onCancel }) {
  const { t } = usePreferences();
  const scope = `community:comment:${postId}:${form ? `${form.type}:${form.id}` : 'new'}`;
  const clearDraft = useClearDraft(scope);
  const [content, setContent] = useDraft(scope, 'content', form?.initial?.content || '');
  const [photos, setPhotos] = useDraft(scope, 'photos', form?.initial?.photos || []);
  const [processing, setProcessing] = useDraft(scope, 'processing', false);
  const [error, setError] = useState('');
  const reporting = form?.type === 'report';
  const label = reporting ? t('Lý do báo cáo', "Reason for reporting") : form?.type === 'reply' ? t(`Trả lời ${form.name}`, `Reply to ${form.name}`) : form?.type === 'edit' ? t('Sửa bình luận', "Edit comment") : t('Nội dung bình luận', "Comment");
  const submitLabel = reporting ? t('Gửi báo cáo', "Submit report") : form?.type === 'reply' ? t('Gửi phản hồi', "Send reply") : form?.type === 'edit' ? t('Lưu bình luận', "Save comment") : t('Gửi bình luận', "Post comment");
  const locked = disabled || processing;

  async function addPhotos(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length) return;
    setProcessing(true);
    setError('');
    try {
      if (files.length + photos.length > 8) throw new Error(t('Mỗi bình luận được đính kèm tối đa 8 ảnh.', "You can attach up to 8 photos to each comment."));
      const next = [...photos, ...await prepareTripPhotos(files)];
      const bytes = next.filter(photo => photo.startsWith('data:')).reduce((sum, photo) => sum + photo.split(',')[1].length * 0.75, 0);
      if (bytes > 8 * 1024 * 1024) throw new Error(t('Tổng ảnh mới cần nhỏ hơn 8 MB.', "New photos must total less than 8 MB."));
      setPhotos(next);
    } catch (err) { setError(err.message); }
    finally { setProcessing(false); }
  }

  return <form className="community-comment-form" onSubmit={async event => {
    event.preventDefault();
    if (locked || (!content.trim() && !photos.length)) return;
    setError('');
    try {
      await onSave({ content, photos });
      clearDraft();
    } catch (err) { setError(err.response?.data?.message || t('Chưa gửi được. Hãy thử lại.', "Could not send. Try again.")); }
  }}>
    <label className="community-comment-field"><span className={form ? undefined : 'community-sr-only'}>{label}</span>
      <textarea autoFocus={Boolean(form)} required={reporting} disabled={locked} maxLength={reporting ? 500 : 2000} rows={form ? 2 : 3}
        placeholder={form ? undefined : t('Chia sẻ cảm nhận hoặc hỏi thêm về chuyến đi…', "Share your thoughts or ask about the trip…")} value={content} onChange={event => setContent(event.target.value)} />
    </label>
    {photos.length > 0 && <div className="community-comment-photos">{photos.map((photo, index) => <figure key={index}>
      <img src={communityImageUrl(photo)} alt={t(`Ảnh đính kèm ${index + 1}`, `Attachment ${index + 1}`)} />
      <button type="button" aria-label={t(`Bỏ ảnh ${index + 1}`, `Remove photo ${index + 1}`)} disabled={locked} onClick={() => setPhotos(current => current.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
    </figure>)}</div>}
    {processing && <p role="status">{t("Đang chuẩn bị ảnh…", "Preparing photos…")}</p>}
    {error && <p role="alert" className="community-error">{error}</p>}
    <div className="community-comment-actions">
      <button className="btn btn-forest" disabled={locked || (!content.trim() && !photos.length)}>{submitLabel}</button>
      {!reporting && <label className="community-attach"><ImagePlus size={18} aria-hidden="true" />{t(" Đính kèm ảnh", " Attach photos")}
        <input className="community-sr-only" disabled={locked} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={addPhotos} />
      </label>}
      {onCancel && <button type="button" className="community-text-button" disabled={disabled} onClick={() => { clearDraft(); onCancel(); }}>{t("Hủy", "Cancel")}</button>}
    </div>
  </form>;
}

function Comment({ item, postOwner, viewer, busy, editor, onEdit, onReply, onDelete, onLike, onReport, children }) {
  const { t } = usePreferences();
  if (item.deleted) return <article className="community-comment"><p className="community-deleted-comment">{t("Bình luận đã bị xóa.", "This comment was deleted.")}</p>{children}</article>;
  const own = viewer === item.author.id;
  const canDelete = own || viewer === postOwner;
  const close = event => {
    const disclosure = event.currentTarget.closest('details');
    disclosure.open = false;
    disclosure.querySelector('summary').focus();
  };
  return <article className={`community-comment${children ? '' : ' community-reply'}`}>
    <header className="community-comment-header">
      <div><strong>{item.author.name}</strong>{item.author.id === postOwner && <span className="community-author-label">{t("Chủ bài viết", "Post author")}</span>}
        <time dateTime={item.createdAt}>{date(item.createdAt)}{item.editedAt && t(' · Đã sửa', "· Edited")}</time></div>
      {viewer && <details className="community-comment-menu" name="community-comment-menu"
        onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
        onKeyDown={event => { if (event.key === 'Escape' && event.currentTarget.open) { event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector('summary').focus(); } }}>
        <summary aria-label={t(`Thao tác bình luận của ${item.author.name}`, `Comment options for ${item.author.name}`)}><Ellipsis size={20} aria-hidden="true" /></summary>
        <div className="community-comment-menu-items">
          {own && <button type="button" disabled={busy} onClick={event => { close(event); onEdit(); }}><Pencil size={16} />{t(" Sửa bình luận", " Edit comment")}</button>}
          {canDelete && <button type="button" disabled={busy} onClick={event => { close(event); onDelete(); }}><Trash2 size={16} />{t(" Xóa bình luận", " Delete comment")}</button>}
          {!own && <button type="button" disabled={busy || item.reported} onClick={event => { close(event); onReport(); }}><Flag size={16} /> {item.reported ? t('Đã báo cáo', "Reported") : t('Báo cáo bình luận', "Report comment")}</button>}
        </div>
      </details>}
    </header>
    {item.content && <p>{item.content}</p>}
    {item.photos?.length > 0 && <div className="community-comment-photos">{item.photos.map((photo, index) => <a key={photo} href={communityImageUrl(photo)} target="_blank" rel="noreferrer">
      <img src={communityImageUrl(photo)} alt={t(`Ảnh đính kèm ${index + 1} của ${item.author.name}`, `Attachment ${index + 1} by ${item.author.name}`)} loading="lazy" />
    </a>)}</div>}
    <div className="community-comment-actions">
      {viewer ? <>
        <button type="button" className="community-like" aria-pressed={Boolean(item.liked)} disabled={busy} onClick={onLike}><ThumbsUp size={16} aria-hidden="true" />{t(" Thích", " Like")}{item.likeCount > 0 && ` · ${item.likeCount}`}</button>
        <button type="button" className="community-text-button" aria-expanded={editor?.type === 'reply'} disabled={busy} onClick={onReply}>{t("Trả lời", "Reply")}</button>
      </> : item.likeCount > 0 && <span className="community-like"><ThumbsUp size={16} aria-hidden="true" /> {item.likeCount}{t(" lượt thích", " likes")}</span>}
    </div>
    {editor?.element}
    {children}
  </article>;
}

export default function CommunityComments({ post, user, onUpdate }) {
  const { t } = usePreferences();
  const location = useLocation();
  const [active, setActive] = useDraft(`community:comments:${post.id}`, 'active', null);
  const [busy, setBusy] = useDraft(`community:comments:${post.id}`, 'busy', false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const viewer = user ? String(user.id) : null;
  const { id } = post;

  function changeComments(transform, count) {
    onUpdate(current => ({ ...current, comments: transform(current.comments), ...(count == null ? {} : { commentCount: count }) }), count);
  }

  function changeComment(rootId, itemId, transform, count) {
    changeComments(comments => comments.flatMap(root => {
      if (root.id !== rootId) return [root];
      if (root.id === itemId) {
        const next = transform(root);
        return next ? [next] : [];
      }
      const replies = root.replies.flatMap(reply => {
        if (reply.id !== itemId) return [reply];
        const next = transform(reply);
        return next ? [next] : [];
      });
      return root.deleted && !replies.length ? [] : [{ ...root, replies }];
    }), count);
  }

  async function run(task, form = false) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await task(); }
    catch (err) {
      if (form) throw err;
      setError(err.response?.data?.message || t('Chưa thực hiện được. Hãy thử lại.', "Could not complete that action. Try again."));
    } finally { setBusy(false); }
  }

  const renderComment = (item, rootId, children) => {
    const select = type => setActive({ type, id: item.id, name: item.author.name, initial: type === 'edit' ? item : null });
    const form = active?.id === item.id ? active : null;
    const editor = form && { type: form.type, element: <CommentForm key={`${form.type}-${item.id}`} postId={id} form={form} disabled={busy} onCancel={() => setActive(null)} onSave={input => run(async () => {
      if (form.type === 'report') {
        await communityService.reportComment(id, item.id, input.content);
        changeComment(rootId, item.id, current => ({ ...current, reported: true }));
        setNotice(t('Đã gửi báo cáo bình luận.', "Comment reported."));
      } else if (form.type === 'edit') {
        const next = await communityService.editComment(id, item.id, input);
        changeComment(rootId, item.id, current => ({ ...current, ...next }));
      } else {
        const next = await communityService.comment(id, { ...input, parentId: item.id });
        changeComment(rootId, rootId, root => ({ ...root, replies: [...(root.replies || []), next.reply] }), next.commentCount);
      }
      setActive(null);
    }, true)} /> };
    return <Comment key={item.id} item={item} postOwner={post.author.id} viewer={viewer} busy={busy} editor={editor}
      onEdit={() => select('edit')} onReport={() => select('report')} onReply={() => form?.type === 'reply' ? setActive(null) : select('reply')}
      onLike={() => run(async () => {
        const next = await communityService.likeComment(id, item.id, !item.liked);
        changeComment(rootId, item.id, current => ({ ...current, ...next }));
      })}
      onDelete={() => {
        if (!window.confirm(t('Xóa bình luận này?', "Delete this comment?"))) return;
        run(async () => {
          const next = await communityService.deleteComment(id, item.id);
          changeComment(rootId, item.id, current => next.comment ? { ...next.comment, replies: current.replies } : null, next.commentCount);
          if (form) setActive(null);
        });
      }}>{children}</Comment>;
  };

  return <section className="community-comments" aria-labelledby="community-comments-heading">
    <h3 id="community-comments-heading" tabIndex={-1}>{t("Bình luận (", "Comments (")}{post.commentCount})</h3>
    {viewer ? <CommentForm postId={id} disabled={busy} onSave={input => run(async () => {
      const next = await communityService.comment(id, input);
      changeComments(current => [{ ...next.comment, replies: [] }, ...current], next.commentCount);
    }, true)} /> : <p><Link to="/login" state={{ from: location.pathname + location.search }}>{t("Đăng nhập", "Sign in")}</Link>{t(" để tham gia bình luận.", " to join the conversation.")}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="community-error">{error}</p>}
    {!post.comments.length && <p>{t("Chưa có bình luận.", "No comments yet.")}</p>}
    {post.comments.map(root => renderComment(root, root.id, (root.replies || []).map(reply => renderComment(reply, root.id))))}
    {post.nextCommentCursor && <button className="btn btn-outline" disabled={busy} onClick={() => run(async () => {
      const next = await communityService.get(id, post.nextCommentCursor);
      onUpdate(current => ({ ...current, comments: [...current.comments, ...next.comments.filter(item => !current.comments.some(existing => existing.id === item.id))], nextCommentCursor: next.nextCommentCursor }));
    })}>{t("Xem bình luận trước", "See earlier comments")}</button>}
  </section>;
}
