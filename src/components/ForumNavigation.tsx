import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useUiText } from '../lib/ui-language';
import OriginIcon from './OriginIcon';

export type ForumTab = 'home' | 'categories' | 'messages' | 'profile';
export interface ForumNavigationProps { active: ForumTab; onNavigate: (tab: ForumTab) => void; onCreate: () => void; hidden?: boolean }
interface Spring { x: number; velocity: number; target: number; damping: number; stiffness: number }
interface Slot { center: number; top: number; width: number; height: number }
interface PointerSession { id: number; origin: number; lastPosition: number; lastTime: number; dragged: boolean; contactWidth: number; contactHeight: number }
type Phase = 'Idle' | 'Preview' | 'Dragging' | 'Settling';

const destinations = [{ id: 'home', label: '首页', icon: 'home' }, { id: 'categories', label: '板块', icon: 'boards' }, { id: 'messages', label: '消息', icon: 'messages' }, { id: 'profile', label: '我的', icon: 'profile' }] as const;
const spring = (x: number, damping: number, stiffness: number): Spring => ({ x, target: x, velocity: 0, damping, stiffness });

/** Closed-form unit-mass spring integration avoids frame-rate-dependent Euler drift. */
export function advanceNavigationSpring(value: Spring, seconds: number): void {
  const omega = Math.sqrt(value.stiffness);
  const distance = value.x - value.target;
  if (value.damping === 1) {
    const coefficient = value.velocity + omega * distance;
    const decay = Math.exp(-omega * seconds);
    value.x = value.target + (distance + coefficient * seconds) * decay;
    value.velocity = (value.velocity - omega * coefficient * seconds) * decay;
  } else {
    const alpha = value.damping * omega;
    const frequency = omega * Math.sqrt(1 - value.damping ** 2);
    const coefficient = (value.velocity + alpha * distance) / frequency;
    const cosine = Math.cos(frequency * seconds);
    const sine = Math.sin(frequency * seconds);
    const decay = Math.exp(-alpha * seconds);
    value.x = value.target + decay * (distance * cosine + coefficient * sine);
    value.velocity = decay * (value.velocity * cosine - (distance * frequency + alpha * coefficient) * sine);
  }
}

export default function ForumNavigation({ active, onNavigate, onCreate, hidden = false }: ForumNavigationProps) {
  const { t } = useUiText();
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const activeIndex = destinations.findIndex((item) => item.id === active);
  const selectedRef = useRef(activeIndex);
  selectedRef.current = activeIndex;
  const physics = useRef({ position: spring(activeIndex, 1, 1000), press: spring(0, 1, 1000), scaleX: spring(1, .6, 250), scaleY: spring(1, .7, 250), slots: [] as Slot[], phase: 'Idle' as Phase, pointer: null as PointerSession | null, frame: 0, previousTime: 0, token: 0 });
  const suppressClick = useRef(false);

  function slotAt(position: number): Slot | undefined {
    const slots = physics.current.slots;
    if (!slots.length) return undefined;
    const bounded = Math.max(0, Math.min(slots.length - 1, position));
    const left = Math.floor(bounded), right = Math.ceil(bounded), fraction = bounded - left;
    const a = slots[left], b = slots[right];
    return { center: a.center + (b.center - a.center) * fraction, top: a.top + (b.top - a.top) * fraction, width: a.width + (b.width - a.width) * fraction, height: a.height + (b.height - a.height) * fraction };
  }

  function targetGeometry(index: number, contact?: PointerSession) {
    const state = physics.current;
    const slot = slotAt(index), basis = state.slots[0];
    if (!slot || !basis) return;
    // Optical press multipliers are unresolved; use measured slot/contact bounds only.
    state.scaleX.target = Math.max(slot.width, contact?.contactWidth || 0) / basis.width;
    state.scaleY.target = Math.max(slot.height, contact?.contactHeight || 0) / basis.height;
  }

  function paint() {
    const state = physics.current;
    const slot = slotAt(state.position.x), basis = state.slots[0];
    if (!slot || !basis || !indicatorRef.current) return;
    indicatorRef.current.style.width = `${basis.width}px`;
    indicatorRef.current.style.height = `${basis.height}px`;
    indicatorRef.current.style.transform = `translate3d(${slot.center - basis.width / 2}px,${slot.top}px,0) scale(${state.scaleX.x},${state.scaleY.x})`;
    navRef.current?.style.setProperty('--oo-navigation-press', String(state.press.x));
    if (navRef.current) navRef.current.dataset.motionState = state.phase;
  }

  function animate() {
    const state = physics.current;
    if (state.frame) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const value of [state.position, state.press, state.scaleX, state.scaleY]) { value.x = value.target; value.velocity = 0; }
      state.phase = state.pointer ? state.phase : 'Idle'; paint(); return;
    }
    state.previousTime = 0;
    const frame = (time: number) => {
      const current = physics.current;
      const seconds = current.previousTime ? Math.min((time - current.previousTime) / 1000, .064) : 1 / 60;
      current.previousTime = time;
      const channels = current.phase === 'Dragging' ? [current.press, current.scaleX, current.scaleY] : [current.position, current.press, current.scaleX, current.scaleY];
      for (const value of channels) advanceNavigationSpring(value, seconds);
      const settled = channels.every((value) => Math.abs(value.x - value.target) < .001 && Math.abs(value.velocity) < .001);
      if (settled) for (const value of channels) { value.x = value.target; value.velocity = 0; }
      if (settled && !current.pointer) current.phase = 'Idle';
      paint();
      current.frame = settled ? 0 : requestAnimationFrame(frame);
    };
    state.frame = requestAnimationFrame(frame);
  }

  useLayoutEffect(() => {
    const element = navRef.current;
    if (!element) return;
    const measure = () => {
      const outer = element.getBoundingClientRect();
      const firstMeasurement = !physics.current.slots.length;
      physics.current.slots = Array.from(element.querySelectorAll<HTMLButtonElement>('[data-destination]')).map((button) => { const rect = button.getBoundingClientRect(); return { center: rect.left - outer.left + rect.width / 2, top: rect.top - outer.top, width: rect.width, height: rect.height }; });
      targetGeometry(selectedRef.current);
      if (firstMeasurement) { const state = physics.current; state.scaleX.x = state.scaleX.target; state.scaleY.x = state.scaleY.target; }
      paint(); animate();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(physics.current.frame); physics.current.frame = 0; };
  }, []);

  useEffect(() => {
    const state = physics.current;
    state.token++; state.pointer = null; state.position.target = activeIndex; state.press.target = 0; state.phase = 'Settling';
    targetGeometry(activeIndex); animate();
  }, [activeIndex]);

  useEffect(() => {
    if (!hidden) return;
    const state = physics.current;
    state.token++; state.pointer = null; state.position.target = selectedRef.current; state.press.target = 0; state.phase = 'Settling';
    targetGeometry(selectedRef.current); animate();
  }, [hidden]);

  function positionFor(clientX: number): number {
    const slots = physics.current.slots;
    const x = clientX - (navRef.current?.getBoundingClientRect().left || 0);
    if (!slots.length || x <= slots[0].center) return 0;
    for (let index = 1; index < slots.length; index++) if (x <= slots[index].center) return index - 1 + (x - slots[index - 1].center) / (slots[index].center - slots[index - 1].center);
    return slots.length - 1;
  }

  function pointerDown(event: ReactPointerEvent<HTMLElement>) {
    // A drag can end without a click. Never consume the next independent tap.
    suppressClick.current = false;
    if (hidden || event.button !== 0 || event.isPrimary === false || physics.current.pointer) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-destination]');
    if (!button) return;
    const index = destinations.findIndex((item) => item.id === button.dataset.destination);
    if (index < 0) return;
    const state = physics.current;
    state.token++; state.phase = 'Preview'; state.press.target = 1; state.position.target = index;
    state.pointer = { id: event.pointerId, origin: event.clientX, lastPosition: index, lastTime: event.timeStamp, dragged: false, contactWidth: event.width, contactHeight: event.height };
    targetGeometry(index, state.pointer); event.currentTarget.setPointerCapture(event.pointerId); animate();
  }

  function pointerMove(event: ReactPointerEvent<HTMLElement>) {
    const state = physics.current, pointer = state.pointer;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.dragged && Math.abs(event.clientX - pointer.origin) <= Math.max(1, pointer.contactWidth) / 2) return;
    pointer.dragged = true; state.phase = 'Dragging';
    const position = positionFor(event.clientX);
    const seconds = Math.max(.001, (event.timeStamp - pointer.lastTime) / 1000);
    state.position.x = position; state.position.target = position; state.position.velocity = (position - pointer.lastPosition) / seconds;
    pointer.lastPosition = position; pointer.lastTime = event.timeStamp;
    targetGeometry(position, pointer); paint(); animate();
  }

  function pointerEnd(event: ReactPointerEvent<HTMLElement>, cancelled = false) {
    const state = physics.current, pointer = state.pointer;
    if (!pointer || pointer.id !== event.pointerId) return;
    const index = cancelled ? selectedRef.current : Math.max(0, Math.min(destinations.length - 1, Math.round(pointer.dragged ? pointer.lastPosition : state.position.target)));
    state.pointer = null; state.press.target = 0; state.position.target = index; state.phase = 'Settling';
    targetGeometry(index); animate();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    suppressClick.current = !cancelled;
    if (!cancelled) onNavigate(destinations[index].id);
  }

  function destination(index: number) {
    const { id, label, icon } = destinations[index];
    return <button type="button" key={id} data-destination={id} className={active === id ? 'is-active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => onNavigate(id)}><OriginIcon name={icon} size={22} /><span>{t(label)}</span></button>;
  }

  return <nav ref={navRef} className={`oo-forum-nav${hidden ? ' is-hidden' : ''}`} inert={hidden} aria-hidden={hidden || undefined} aria-label={t('主导航')} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={(event) => pointerEnd(event)} onPointerCancel={(event) => pointerEnd(event, true)} onClickCapture={(event) => { if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}><span className="oo-forum-indicator" ref={indicatorRef} aria-hidden="true" />{destination(0)}{destination(1)}<button type="button" className="oo-forum-create" aria-label={t('发布新帖子')} onClick={onCreate}><OriginIcon name="compose" size={23} /></button>{destination(2)}{destination(3)}</nav>;
}
