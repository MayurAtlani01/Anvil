import React, { useEffect, useRef } from 'react';
import { mountSparks } from './sparks';

export const SparkCanvas: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => mountSparks(ref.current!), []);
  return <canvas ref={ref} aria-hidden="true" className="fixed inset-0 z-30 pointer-events-none" />;
};
