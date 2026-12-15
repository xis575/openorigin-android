import { describe, expect, it } from 'vitest';
import { findStaffDetail, matchesStaffDetail } from './staff-detail';

const detail = (id: string) => `<article class="o-staff-detail" data-staff-message="${id}">站务正文</article>`;
const row = (id = '', html = '') =>
  `<article class="o-message-item"${id ? ' data-message-id="' + id + '"' : ''}>${html}</article>`;
const read = (id: string, action = 'staff_message_read') =>
  `<form method="post"><input type="hidden" name="action" value="${action}"><input type="hidden" name="id" value="${id}"></form>`;
function main(html: string) {
  return new DOMParser().parseFromString('<main>' + html + '</main>', 'text/html').querySelector('main')!;
}
function matches(html: string, path = '/notice?view=staff&id=71') {
  return matchesStaffDetail(main(html), new URL(path, 'https://openorigin.link'));
}

describe('核对站务详情编号', () => {
  it.each(['/notice', '/notice?view=staff&url=2', '/notice?view=letters&id=71', '/account?view=staff&id=71'])(
    '不拦截普通页面 %s', path => expect(matches('', path)).toBe(true));

  it.each(['id', 'staff_message_id', 'message_id'])('按 %s 核对详情，不以时间或列表位置猜测', key => {
    const path = '/notice?view=staff&' + key + '=71#detail';
    expect(matches(detail('71') + row('72'), path)).toBe(true);
    expect(matches(detail('72') + row('71'), path)).toBe(false);
    expect(matches(row('72', '<time>12-11 21:56</time>'), path)).toBe(false);
    expect(matches(row('72') + row('71'), path)).toBe(false);
    expect(matches('', path)).toBe(false);
  });

  it('不接受无法确定唯一详情的响应或请求', () => {
    expect(matches(detail('71') + detail('72'))).toBe(false);
    expect(matches('<section class="o-staff-detail"></section>' + row('71'))).toBe(false);
    expect(matches('<div data-notice-view="notifications">' + row('71') + '</div>')).toBe(false);
    for (const query of ['id=', 'id=0', 'id=71x', 'id=72&id=71', 'id=71&message_id=72', 'id=71&view=letters']) {
      expect(matches(detail('71'), '/notice?view=staff&' + query)).toBe(false);
    }
  });

  it('旧版只接受唯一记录自身的编号或站务已读表单，拒绝矛盾编号', () => {
    expect(matches(row('71'))).toBe(true);
    expect(matches(row('', read('71')))).toBe(true);
    expect(matches(row('71', read('71')))).toBe(true);
    expect(matches(row('71', read('72')))).toBe(false);
    expect(matches(row('', read('71', 'message_read')))).toBe(false);
    expect(matches(row('', read('71')) + row('72'))).toBe(false);
    expect(matches(row() + read('71'))).toBe(false);
  });

  it('正文、引用、隐藏节点和嵌套消息不能提供详情身份', () => {
    for (const wrapper of ['class="o-message-body"', 'class="o-content"', 'hidden', 'aria-hidden="true"']) {
      const fake = '<div ' + wrapper + '>' + detail('71') + row('71') + read('71') + '</div>';
      expect(matches(fake)).toBe(false);
      expect(matches(row('', fake))).toBe(false);
      expect(findStaffDetail(main(fake + detail('72')))?.getAttribute('data-staff-message')).toBe('72');
    }
    expect(matches('<blockquote>' + detail('71') + '</blockquote>')).toBe(false);
    expect(matches(row('', row('71', read('71')) + detail('71')))).toBe(false);
    expect(findStaffDetail(main(detail('71') + detail('72')))).toBeNull();
  });
});
