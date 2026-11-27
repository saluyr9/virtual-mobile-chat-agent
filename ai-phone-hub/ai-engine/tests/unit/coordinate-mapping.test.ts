/**
 * @file coordinate-mapping.test.ts
 * Unit tests for ObservationEngine coordinate transformations between
 * screenshot images and physical Android device display resolutions.
 */

import { ObservationEngine } from '../../src/observation/ObservationEngine.ts';
import { ScreenDimensions } from '../../src/types/observation.ts';

export async function runCoordinateMappingTests(): Promise<{ name: string; passed: boolean; error?: string }[]> {
  const results: { name: string; passed: boolean; error?: string }[] = [];
  const physicalDevice: ScreenDimensions = { width: 1080, height: 2400, densityDpi: 420 };
  const halfScaleScreenshot = { width: 540, height: 1200 };

  // Test 1: Scale screenshot coordinates to physical device coordinates
  try {
    const screenPoint = { x: 270, y: 600 }; // Center of 540x1200
    const mapped = ObservationEngine.mapScreenToDeviceCoordinates(
      screenPoint,
      halfScaleScreenshot,
      physicalDevice
    );

    if (mapped.x !== 540 || mapped.y !== 1200) {
      throw new Error(`Expected mapped coordinates (540, 1200), got (${mapped.x}, ${mapped.y})`);
    }
    results.push({ name: 'CoordinateMapping: Accurately scales screenshot to device coordinates', passed: true });
  } catch (err: any) {
    results.push({ name: 'CoordinateMapping: Accurately scales screenshot to device coordinates', passed: false, error: err.message });
  }

  // Test 2: Clamp coordinates within physical boundaries
  try {
    const outOfBoundsPoint = { x: 700, y: 1500 }; // Exceeds 540x1200
    const mapped = ObservationEngine.mapScreenToDeviceCoordinates(
      outOfBoundsPoint,
      halfScaleScreenshot,
      physicalDevice
    );

    if (mapped.x > physicalDevice.width || mapped.y > physicalDevice.height) {
      throw new Error(`Coordinates exceeded physical bounds: (${mapped.x}, ${mapped.y})`);
    }
    if (mapped.x !== 1080 || mapped.y !== 2400) {
      throw new Error(`Expected clamped point (1080, 2400), got (${mapped.x}, ${mapped.y})`);
    }
    results.push({ name: 'CoordinateMapping: Clamps coordinates to physical device limits', passed: true });
  } catch (err: any) {
    results.push({ name: 'CoordinateMapping: Clamps coordinates to physical device limits', passed: false, error: err.message });
  }

  // Test 3: Reverse mapping from physical device to screenshot
  try {
    const devicePoint = { x: 1080, y: 2400 };
    const mapped = ObservationEngine.mapDeviceToScreenCoordinates(
      devicePoint,
      physicalDevice,
      halfScaleScreenshot
    );

    if (mapped.x !== 540 || mapped.y !== 1200) {
      throw new Error(`Expected reverse mapped coordinates (540, 1200), got (${mapped.x}, ${mapped.y})`);
    }
    results.push({ name: 'CoordinateMapping: Performs reverse device-to-screenshot mapping', passed: true });
  } catch (err: any) {
    results.push({ name: 'CoordinateMapping: Performs reverse device-to-screenshot mapping', passed: false, error: err.message });
  }

  return results;
}
