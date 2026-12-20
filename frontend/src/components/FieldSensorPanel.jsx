import React from 'react';
import { HardwareStatusStrip } from './HardwareStatusStrip';

export function FieldSensorPanel({ compass, gps }) {
  return <HardwareStatusStrip gps={gps} compass={compass} />;
}
