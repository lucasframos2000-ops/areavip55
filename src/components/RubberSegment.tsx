import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import './RubberSegment.css';

type SegmentItem = string | { value: string; label: ReactNode; icon?: ReactNode };
type SegmentSize = 'sm' | 'md' | 'lg';

type RubberSegmentProps = {
  items: SegmentItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, index: number) => void;
  trackColor?: string;
  thumbColor?: string;
  textColor?: string;
  activeTextColor?: string;
  size?: SegmentSize;
  radius?: number;
  inset?: number;
  equalSlots?: boolean;
  stretch?: number;
  squash?: number;
  speed?: number;
  glide?: number;
  draggable?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
};

type Slot = { left: number; right: number };
type DragState = {
  pointerId: number;
  startX: number;
  slot: number;
  onThumb: boolean;
  live: boolean;
  offset: number;
  width: number;
  history: Array<[number, number]>;
};

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const SIZES: Record<SegmentSize, { height: number; font: number; padding: number; min: number }> = {
  sm: { height: 28, font: 12, padding: 10, min: 36 },
  md: { height: 36, font: 13, padding: 14, min: 44 },
  lg: { height: 44, font: 14, padding: 18, min: 48 },
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const rubber = (over: number, dimension: number) => (over * dimension * 0.55) / (dimension + 0.55 * Math.abs(over));
const velocityOf = (history: Array<[number, number]>, now: number) => {
  const recent = history.filter(([time]) => now - time <= 100);
  if (recent.length < 2) return 0;
  const [firstTime, firstX] = recent[0];
  const [lastTime, lastX] = recent[recent.length - 1];
  return lastTime - firstTime >= 8 ? ((lastX - firstX) / (lastTime - firstTime)) * 1000 : 0;
};

export default function RubberSegment({
  items,
  value,
  defaultValue,
  onChange,
  trackColor = '#27272a',
  thumbColor = '#fafafa',
  textColor = '#fafafa',
  activeTextColor = '#18181b',
  size = 'md',
  radius = 10,
  inset = 3,
  equalSlots = true,
  stretch = 100,
  squash = 3,
  speed = 1,
  glide = 75,
  draggable = true,
  disabled = false,
  className = '',
  'aria-label': ariaLabel = 'Segmented control',
}: RubberSegmentProps) {
  const list = useMemo(
    () => items.map((item) => (typeof item === 'string' ? { value: item, label: item } : item)),
    [items],
  );
  const [innerValue, setInnerValue] = useState(defaultValue ?? list[0]?.value ?? '');
  const current = value ?? innerValue;
  const selectedIndex = Math.max(0, list.findIndex((item) => item.value === current));
  const reduceMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const slots = useRef<Slot[]>([]);
  const box = useRef<DOMRect | null>(null);
  const committed = useRef(selectedIndex);
  const drag = useRef<DragState | null>(null);
  const releaseTimer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const edgeLeft = useMotionValue(0);
  const edgeRight = useMotionValue(0);
  const innerWidth = useMotionValue(0);
  const thumbRadius = Math.max(0, radius - inset);
  const clipPath = useTransform(
    [edgeLeft, edgeRight, innerWidth],
    ([left, right, width]) =>
      `inset(0 ${Math.max(0, Number(width) - Number(right))}px 0 ${Math.max(0, Number(left))}px round ${thumbRadius}px)`,
  );
  const preset = SIZES[size] ?? SIZES.md;

  const jumpTo = (index: number) => {
    const slot = slots.current[index];
    if (!slot) return;
    window.clearTimeout(releaseTimer.current);
    edgeLeft.jump(slot.left);
    edgeRight.jump(slot.right);
  };

  const measure = () => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    box.current = rect;
    slots.current = list.map((_, index) => {
      const element = itemRefs.current[index];
      if (!element) return { left: 0, right: 0 };
      const itemRect = element.getBoundingClientRect();
      return { left: itemRect.left - rect.left - inset, right: itemRect.right - rect.left - inset };
    });
    innerWidth.set(rect.width - inset * 2);
    jumpTo(committed.current);
  };

  useLayoutEffect(() => {
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (observer && trackRef.current) observer.observe(trackRef.current);
    if (typeof document !== 'undefined' && document.fonts) void document.fonts.ready.then(measure);
    return () => observer?.disconnect();
    // The list key deliberately tracks only slot values, not rendered labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.map((item) => item.value).join('|'), size, inset, equalSlots]);

  useEffect(() => {
    if (!drag.current && committed.current !== selectedIndex) {
      committed.current = selectedIndex;
      jumpTo(selectedIndex);
    }
  });

  useEffect(
    () => () => {
      window.clearTimeout(releaseTimer.current);
      edgeLeft.stop();
      edgeRight.stop();
    },
    [edgeLeft, edgeRight],
  );

  const commit = (index: number) => {
    const next = list[index];
    if (!next) return;
    committed.current = index;
    if (index === selectedIndex) return;
    if (value === undefined) setInnerValue(next.value);
    onChange?.(next.value, index);
  };

  const land = (index: number, velocity: number | null, squashEdge: boolean) => {
    const slot = slots.current[index];
    if (!slot) return;
    const generationId = ++generation.current;
    const direction = Math.sign((slot.left + slot.right) / 2 - (edgeLeft.get() + edgeRight.get()) / 2) || 1;
    const leading = direction > 0 ? edgeRight : edgeLeft;
    const trailing = direction > 0 ? edgeLeft : edgeRight;
    const leadTarget = direction > 0 ? slot.right : slot.left;
    const trailTarget = direction > 0 ? slot.left : slot.right;
    const safeVelocity = (motionValue: typeof edgeLeft) =>
      clamp(velocity ?? motionValue.getVelocity(), -2000, 2000);
    animate(leading, leadTarget, {
      type: 'spring',
      duration: velocity === null ? 0.3 : 0.4,
      bounce: velocity === null ? 0 : 0.2,
      velocity: safeVelocity(leading),
    });
    if (!squashEdge || squash <= 0) {
      animate(trailing, trailTarget, { type: 'spring', duration: 0.3, bounce: 0, velocity: safeVelocity(trailing) });
      return;
    }
    void animate(trailing, trailTarget + direction * squash, {
      type: 'spring',
      duration: 0.3,
      bounce: 0,
      velocity: safeVelocity(trailing),
    }).then(() => {
      if (generation.current === generationId) {
        void animate(trailing, trailTarget, { type: 'spring', duration: 0.16, bounce: 0 });
      }
    });
  };

  const travel = (from: number, to: number) => {
    const fromSlot = slots.current[from];
    const toSlot = slots.current[to];
    if (!fromSlot || !toSlot) return;
    generation.current += 1;
    if (reduceMotion) {
      jumpTo(to);
      return;
    }
    const amount = stretch / 100;
    const duration = Math.max(0.04, 0.19 / Math.max(0.25, speed));
    void animate(edgeLeft, toSlot.left + (Math.min(fromSlot.left, toSlot.left) - toSlot.left) * amount, {
      duration,
      ease: EASE_OUT,
    });
    void animate(edgeRight, toSlot.right + (Math.max(fromSlot.right, toSlot.right) - toSlot.right) * amount, {
      duration,
      ease: EASE_OUT,
    });
    releaseTimer.current = window.setTimeout(() => land(to, null, true), duration * 1000 * 0.8);
  };

  const localX = (event: { clientX: number }) => event.clientX - (box.current?.left ?? 0) - inset;

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>, index: number) => {
    if (disabled || drag.current || event.button !== 0 || !trackRef.current) return;
    box.current = trackRef.current.getBoundingClientRect();
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    const x = localX(event);
    const onThumb = draggable && x >= edgeLeft.get() && x <= edgeRight.get();
    drag.current = {
      pointerId: event.pointerId,
      startX: x,
      slot: index,
      onThumb,
      live: false,
      offset: 0,
      width: 0,
      history: [[event.timeStamp, x]],
    };
    if (onThumb) {
      window.clearTimeout(releaseTimer.current);
      generation.current += 1;
      edgeLeft.stop();
      edgeRight.stop();
    } else if (!reduceMotion) {
      event.currentTarget.dataset.pressed = '';
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId || !state.onThumb) return;
    const x = localX(event);
    state.history.push([event.timeStamp, x]);
    if (state.history.length > 8) state.history.shift();
    if (!state.live) {
      if (Math.abs(x - state.startX) < 4) return;
      state.live = true;
      state.offset = x - edgeLeft.get();
      state.width = edgeRight.get() - edgeLeft.get();
      if (trackRef.current) trackRef.current.dataset.held = '';
    }
    const width = innerWidth.get();
    const left = x - state.offset;
    const maxLeft = width - state.width;
    if (reduceMotion) {
      const next = clamp(left, 0, maxLeft);
      edgeLeft.set(next);
      edgeRight.set(next + state.width);
    } else if (left < 0) {
      edgeLeft.set(0);
      edgeRight.set(state.width - rubber(-left, state.width));
    } else if (left > maxLeft) {
      edgeRight.set(width);
      edgeLeft.set(maxLeft + rubber(left - maxLeft, state.width));
    } else {
      edgeLeft.set(left);
      edgeRight.set(left + state.width);
    }
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    drag.current = null;
    if (trackRef.current) delete trackRef.current.dataset.held;
    const element = itemRefs.current[state.slot];
    if (element) delete element.dataset.pressed;
    const x = localX(event);
    if (!state.live) {
      if (Math.abs(x - state.startX) <= 10 && state.slot !== committed.current) {
        const from = committed.current;
        commit(state.slot);
        travel(from, state.slot);
      }
      return;
    }
    const velocity = velocityOf(state.history, event.timeStamp);
    const projected = (velocity / 1000) * (1 - 0.1 * Math.pow(0.05, glide / 100));
    const centers = slots.current.map((slot) => (slot.left + slot.right) / 2);
    let next = centers.reduce((best, center, index) =>
      Math.abs(center - (edgeLeft.get() + edgeRight.get()) / 2 - projected) <
        Math.abs(centers[best] - (edgeLeft.get() + edgeRight.get()) / 2 - projected)
        ? index
        : best, 0);
    if (Math.abs(velocity) > 110 && next === committed.current) next = clamp(next + Math.sign(velocity), 0, list.length - 1);
    commit(next);
    if (reduceMotion) jumpTo(next);
    else land(next, velocity, Math.abs(velocity) > 110);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const last = list.length - 1;
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(last, selectedIndex + 1);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, selectedIndex - 1);
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    if (next === selectedIndex) return;
    const from = committed.current;
    commit(next);
    jumpTo(next);
    itemRefs.current[next]?.focus();
    if (from !== next) travel(from, next);
  };

  const style = {
    '--rs-track': trackColor,
    '--rs-thumb': thumbColor,
    '--rs-ink': textColor,
    '--rs-ink-active': activeTextColor,
    '--rs-radius': `${radius}px`,
    '--rs-inset': `${inset}px`,
    '--rs-thumb-radius': `${thumbRadius}px`,
    '--rs-h': `${preset.height}px`,
    '--rs-font': `${preset.font}px`,
    '--rs-pad': `${preset.padding}px`,
    '--rs-min': `${preset.min}px`,
  } as CSSProperties;

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      data-equal={equalSlots ? '' : undefined}
      data-draggable={draggable && !disabled ? '' : undefined}
      className={`rubber-segment${className ? ` ${className}` : ''}`}
      style={style}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
    >
      {list.map((item, index) => (
        <button
          key={item.value}
          ref={(element) => { itemRefs.current[index] = element; }}
          type="button"
          role="radio"
          aria-checked={index === selectedIndex}
          tabIndex={index === selectedIndex ? 0 : -1}
          disabled={disabled}
          className="rubber-segment__item"
          onPointerDown={(event) => handlePointerDown(event, index)}
          onKeyDown={handleKeyDown}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
      <motion.div className="rubber-segment__thumb" aria-hidden="true" style={{ clipPath }}>
        {list.map((item) => (
          <span key={item.value} className="rubber-segment__item rubber-segment__copy">
            {item.icon}
            {item.label}
          </span>
        ))}
      </motion.div>
    </div>
  );
}
