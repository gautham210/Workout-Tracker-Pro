'use client';

import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { Children, cloneElement, useMemo, useRef } from 'react';
import { NavLink } from 'react-router-dom';

import './Dock.css';

function DockItem({
  children,
  className = '',
  onClick,
  to,
  mouseX,
  spring,
  distance,
  magnification,
  baseItemSize,
  label,
  ariaCurrent,
  reduceMotion,
}) {
  const ref = useRef(null);
  const isHovered = useMotionValue(0);

  const mouseDistance = useTransform(mouseX, (val) => {
    const rect = ref.current?.getBoundingClientRect() ?? {
      x: 0,
      width: baseItemSize,
    };
    return val - rect.x - baseItemSize / 2;
  });

  const targetSize = useTransform(mouseDistance, [-distance, 0, distance], [baseItemSize, magnification, baseItemSize]);
  const size = useSpring(targetSize, spring);

  const animatedStyle = reduceMotion
    ? { width: baseItemSize, height: baseItemSize }
    : { width: size, height: size };

  const content = Children.map(children, (child) => (child ? cloneElement(child, { isHovered }) : null));

  if (to) {
    return (
      <motion.div
        ref={ref}
        style={animatedStyle}
        onHoverStart={() => !reduceMotion && isHovered.set(1)}
        onHoverEnd={() => isHovered.set(0)}
        className={`dock-item ${className}`}
      >
        <NavLink
          to={to}
          end={to === '/'}
          className="dock-link"
          aria-label={label}
          aria-current={ariaCurrent}
          onClick={onClick}
        >
          {content}
        </NavLink>
      </motion.div>
    );
  }

  return (
    <motion.button
      ref={ref}
      type="button"
      style={animatedStyle}
      onHoverStart={() => !reduceMotion && isHovered.set(1)}
      onHoverEnd={() => isHovered.set(0)}
      onClick={onClick}
      className={`dock-item ${className}`}
      aria-label={label}
      aria-current={ariaCurrent}
    >
      {content}
    </motion.button>
  );
}

function DockIcon({ children, className = '' }) {
  return <div className={`dock-icon ${className}`}>{children}</div>;
}

export default function Dock({
  items,
  className = '',
  spring = { mass: 0.1, stiffness: 150, damping: 12 },
  magnification = 70,
  distance = 200,
  panelHeight = 68,
  dockHeight = 256,
  baseItemSize = 50,
}) {
  const reduceMotion = useReducedMotion();
  const mouseX = useMotionValue(Infinity);
  const isHovered = useMotionValue(0);

  const maxHeight = useMemo(
    () => Math.max(dockHeight, magnification + magnification / 2 + 4),
    [magnification, dockHeight],
  );
  const heightRow = useTransform(isHovered, [0, 1], [panelHeight, maxHeight]);
  const height = useSpring(heightRow, spring);

  return (
    <motion.div style={{ height: reduceMotion ? panelHeight : height, scrollbarWidth: 'none' }} className="dock-outer">
      <motion.div
        onMouseMove={({ pageX }) => {
          if (reduceMotion) return;
          isHovered.set(1);
          mouseX.set(pageX);
        }}
        onMouseLeave={() => {
          isHovered.set(0);
          mouseX.set(Infinity);
        }}
        className={`dock-panel ${className}`}
        style={{ height: panelHeight }}
      >
        {items.map((item, index) => (
          <DockItem
            key={item.to || item.label || index}
            to={item.to}
            onClick={item.onClick}
            className={item.className}
            mouseX={mouseX}
            spring={spring}
            distance={distance}
            magnification={magnification}
            baseItemSize={baseItemSize}
            label={item.label}
            ariaCurrent={item.active ? 'page' : undefined}
            reduceMotion={reduceMotion}
          >
            <DockIcon>{item.icon}</DockIcon>
          </DockItem>
        ))}
      </motion.div>
    </motion.div>
  );
}
