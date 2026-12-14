import { CommunityActionError } from './community-actions';

export interface ReplyReaction { active: boolean; count: number }

interface Target {
  csrf: string;
  topic: string;
  type: string;
  id: string;
  visibility: string;
}

// Only a live instance from the parser (or a confirmed response) can submit.
const targets = new WeakMap<ReplyReaction, Target>();
const pending = new Set<string>();
const excluded = '.o-content,.o-quote,blockquote,pre,code,template,[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],[disabled],.is-static,[data-busy="1"]';

function bind(value: ReplyReaction, target: Target): ReplyReaction {
  targets.set(value, target);
  return value;
}

function countOf(raw: unknown): number | undefined {
  const count = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

export function parseReplyReaction(row: Element, topicId: string): ReplyReaction | undefined {
  const anchor = /^(reply|hui)-([1-9]\d*)$/.exec(row.id);
  if (!anchor || !/^[1-9]\d*$/.test(topicId) || !row.matches('.o-reply,.o-reply-child')) return;
  const doc = row.ownerDocument;
  const boxes = row.querySelectorAll<HTMLElement>(':scope > .o-reply-body-col > .o-reply-footer > [data-reply-reactions]');
  if (boxes.length !== 1) return;
  const box = boxes[0];
  const { topic, targetType: type, targetId: id, visibility } = box.dataset;
  if (topic !== topicId || type !== anchor[1] || id !== anchor[2] || !visibility || !/^\d+$/.test(visibility)) return;
  const buttons = box.querySelectorAll(':scope > button.o-reply-like-btn[data-react-key="plus1"]');
  if (buttons.length !== 1) return; // Guest counts are static spans, not controls.
  const button = buttons[0];
  if (button.matches(':disabled') || button.closest(excluded) || doc.querySelectorAll('#' + row.id).length !== 1) return;
  const tokens = doc.head.querySelectorAll<HTMLMetaElement>('meta[name="csrf-token"]');
  const csrf = tokens[0]?.content;
  if (tokens.length !== 1 || !csrf || csrf.length < 8 || csrf.length > 4096 || /[\s\0]|\[REDACTED\]/.test(csrf)) return;
  const pressed = button.getAttribute('aria-pressed');
  if (pressed !== null && pressed !== 'true' && pressed !== 'false') return;
  const active = pressed === null ? button.classList.contains('is-active') : pressed === 'true';
  const counts = button.querySelectorAll(':scope > .o-reply-like-count');
  const count = countOf(counts[0]?.textContent?.trim() || '0');
  if (counts.length > 1 || count === undefined || (active && !count)) return;
  return bind({ active, count }, { csrf, topic, type, id, visibility });
}

function uncertain() {
  return new CommunityActionError('点赞结果未确认，请刷新评论核对。', { code: 'uncertain', requiresReload: true });
}

function readReaction(payload: unknown): ReplyReaction {
  if (!payload || typeof payload !== 'object') throw uncertain();
  const { ok, error, reactions } = payload as Record<string, unknown>;
  if ((ok !== undefined && ok !== true && ok !== 1) || error || !Array.isArray(reactions)) throw uncertain();
  // The forum omits the plus1 entry after the final like is removed.
  if (reactions.some(item => !item || typeof item.key !== 'string' || !item.key)) throw uncertain();
  const plus = reactions.filter(item => item.key === 'plus1');
  if (!plus.length) return { active: false, count: 0 };
  const { active: state, count: raw } = plus[0];
  const active = state === true || state === 1 ? true : state === false || state === 0 ? false : undefined;
  const count = countOf(raw);
  if (plus.length !== 1 || active === undefined || count === undefined || (active && !count)) throw uncertain();
  return { active, count };
}

export async function toggleReplyReaction(reaction: ReplyReaction, signal: AbortSignal): Promise<ReplyReaction> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const target = targets.get(reaction);
  if (!target) throw new CommunityActionError('请刷新评论后再点赞。', { code: 'context_expired', requiresReload: true });
  const key = [target.topic, target.type, target.id].join(':');
  if (pending.has(key)) throw new CommunityActionError('这条评论正在处理点赞。', { code: 'busy' });

  const body = new FormData();
  body.set('_csrf', target.csrf);
  body.set('action', 'reply_react');
  body.set('topic_id', target.topic);
  body.set('target_type', target.type);
  body.set('target_id', target.id);
  body.set('reaction_key', 'plus1');
  body.set('expected_visibility_version', target.visibility);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, 20_000);
  pending.add(key);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + '/actions/community', {
      method: 'POST', body, signal: controller.signal, credentials: 'same-origin', mode: 'same-origin',
      cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' },
    });
    if (response.status === 401 || response.status === 403) throw new CommunityActionError('登录状态或点赞权限已变化，请刷新评论。', {
      code: response.status === 401 ? 'login_required' : 'permission_denied', requiresReload: true,
    });
    if (response.status === 429) throw new CommunityActionError('操作太频繁，请稍后刷新评论。', { code: 'rate_limited', requiresReload: true });
    if (!response.ok || response.redirected || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || '')) throw uncertain();
    const text = await response.text();
    if (controller.signal.aborted || text.length > 65_536) throw uncertain();
    return bind(readReaction(JSON.parse(text)), target);
  } catch (error) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    throw error instanceof CommunityActionError ? error : uncertain();
  } finally {
    // reply_react toggles rather than setting a desired state. Never replay a sent request.
    targets.delete(reaction);
    pending.delete(key);
    window.clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
