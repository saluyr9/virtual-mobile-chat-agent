/**
 * @file observation.ts
 * Portable observation interfaces for Android screen states, UI hierarchies,
 * visual element recognition, and coordinate transformations.
 */

export interface ElementBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

export interface UIElement {
  id: string;
  resourceId?: string;
  text?: string;
  contentDescription?: string;
  className?: string;
  packageName?: string;
  bounds: ElementBounds;
  clickable: boolean;
  scrollable?: boolean;
  focused?: boolean;
  visible: boolean;
  children?: UIElement[];
}

export interface ScreenDimensions {
  width: number;
  height: number;
  densityDpi?: number;
}

export interface ScreenshotMetadata {
  width: number;
  height: number;
  format: 'png' | 'jpeg';
  timestamp: number;
  base64Data?: string;
}

export interface ScreenState {
  timestamp: number;
  currentPackage: string;
  currentActivity?: string;
  dimensions: ScreenDimensions;
  allVisibleTexts: string[];
  elements: UIElement[];
  rawHierarchyXml?: string;
  screenshot?: ScreenshotMetadata;
  screenshotBase64?: string; // For backward compatibility
  hasVisionSupport: boolean;
  visionModelName?: string;
}

export interface ScreenChangeDiff {
  changed: boolean;
  packageChanged: boolean;
  previousPackage?: string;
  currentPackage?: string;
  addedTexts: string[];
  removedTexts: string[];
  elementCountDelta: number;
  layoutShiftScore?: number;
  similarityRatio: number; // 0.0 (completely new screen) to 1.0 (identical)
  summary: string;
}

/**
 * Coordinate mapping interface for translating between image coordinates
 * and physical device display coordinates.
 */
export interface CoordinateMapping {
  screenshotWidth: number;
  screenshotHeight: number;
  deviceWidth: number;
  deviceHeight: number;
  scaleX: number;
  scaleY: number;
}
