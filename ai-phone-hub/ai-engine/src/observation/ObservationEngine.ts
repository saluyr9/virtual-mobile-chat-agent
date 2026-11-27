/**
 * @file ObservationEngine.ts
 * Screen observation engine:
 * - Processes Android UI hierarchy, extracts visible texts and interactive elements
 * - Computes screen state differences (text overlap, package change, layout changes)
 * - Performs bidirectional coordinate mapping between screenshot image dimensions and physical device display dimensions
 * - Strictly respects vision capability flags (no fake screenshot OCR without a vision model)
 */

import {
  ScreenState,
  ScreenChangeDiff,
  UIElement,
  ElementBounds,
  ScreenDimensions,
  CoordinateMapping,
} from '../types/observation.ts';

export class ObservationEngine {
  /**
   * Computes a structured difference between two consecutive screen observations.
   */
  public static computeDiff(before: ScreenState, after: ScreenState): ScreenChangeDiff {
    const packageChanged = before.currentPackage !== after.currentPackage;

    const beforeTextsSet = new Set(before.allVisibleTexts.map((t) => t.trim().toLowerCase()));
    const afterTextsSet = new Set(after.allVisibleTexts.map((t) => t.trim().toLowerCase()));

    const addedTexts = after.allVisibleTexts.filter(
      (t) => !beforeTextsSet.has(t.trim().toLowerCase())
    );

    const removedTexts = before.allVisibleTexts.filter(
      (t) => !afterTextsSet.has(t.trim().toLowerCase())
    );

    // Compute similarity ratio based on visible text overlap
    const intersectionCount = [...afterTextsSet].filter((t) => beforeTextsSet.has(t)).length;
    const unionCount = new Set([...beforeTextsSet, ...afterTextsSet]).size;
    const similarityRatio = unionCount === 0 ? 1.0 : intersectionCount / unionCount;

    const elementCountDelta = after.elements.length - before.elements.length;

    // Estimate layout shift score (ratio of elements that changed bounds)
    let layoutShiftScore = 0;
    if (before.elements.length > 0 && after.elements.length > 0) {
      const beforeMap = new Map(before.elements.map((e) => [e.id, e.bounds]));
      let shifted = 0;
      for (const afterEl of after.elements) {
        const b = beforeMap.get(afterEl.id);
        if (b && (b.centerX !== afterEl.bounds.centerX || b.centerY !== afterEl.bounds.centerY)) {
          shifted++;
        }
      }
      layoutShiftScore = shifted / after.elements.length;
    }

    const changed =
      packageChanged ||
      addedTexts.length > 0 ||
      removedTexts.length > 0 ||
      Math.abs(elementCountDelta) > 0 ||
      similarityRatio < 0.95 ||
      layoutShiftScore > 0.1;

    let summary = '';
    if (!changed) {
      summary = 'Screen state remained unchanged.';
    } else if (packageChanged) {
      summary = `Foreground app changed from '${before.currentPackage}' to '${after.currentPackage}'.`;
    } else {
      const addedSummary = addedTexts.slice(0, 3).join(', ');
      summary = `Screen updated: ${addedTexts.length} new texts appeared (${addedSummary}${
        addedTexts.length > 3 ? '...' : ''
      }), similarity: ${(similarityRatio * 100).toFixed(1)}%.`;
    }

    return {
      changed,
      packageChanged,
      previousPackage: before.currentPackage,
      currentPackage: after.currentPackage,
      addedTexts,
      removedTexts,
      elementCountDelta,
      layoutShiftScore,
      similarityRatio,
      summary,
    };
  }

  /**
   * Maps pixel coordinates from a captured screenshot (or downscaled image)
   * to actual physical Android device touch coordinates.
   */
  public static mapScreenToDeviceCoordinates(
    point: { x: number; y: number },
    screenshotDim: { width: number; height: number },
    deviceDim: ScreenDimensions
  ): { x: number; y: number } {
    if (screenshotDim.width <= 0 || screenshotDim.height <= 0) {
      return { x: point.x, y: point.y };
    }

    const scaleX = deviceDim.width / screenshotDim.width;
    const scaleY = deviceDim.height / screenshotDim.height;

    const targetX = Math.round(point.x * scaleX);
    const targetY = Math.round(point.y * scaleY);

    // Clamp to physical boundaries
    return {
      x: Math.max(0, Math.min(targetX, deviceDim.width)),
      y: Math.max(0, Math.min(targetY, deviceDim.height)),
    };
  }

  /**
   * Maps physical Android device coordinates to screenshot image coordinates.
   */
  public static mapDeviceToScreenCoordinates(
    point: { x: number; y: number },
    deviceDim: ScreenDimensions,
    screenshotDim: { width: number; height: number }
  ): { x: number; y: number } {
    if (deviceDim.width <= 0 || deviceDim.height <= 0) {
      return { x: point.x, y: point.y };
    }

    const scaleX = screenshotDim.width / deviceDim.width;
    const scaleY = screenshotDim.height / deviceDim.height;

    return {
      x: Math.round(point.x * scaleX),
      y: Math.round(point.y * scaleY),
    };
  }

  /**
   * Computes complete coordinate transformation metadata.
   */
  public static getCoordinateMapping(
    screenshotDim: { width: number; height: number },
    deviceDim: ScreenDimensions
  ): CoordinateMapping {
    return {
      screenshotWidth: screenshotDim.width,
      screenshotHeight: screenshotDim.height,
      deviceWidth: deviceDim.width,
      deviceHeight: deviceDim.height,
      scaleX: screenshotDim.width > 0 ? deviceDim.width / screenshotDim.width : 1,
      scaleY: screenshotDim.height > 0 ? deviceDim.height / screenshotDim.height : 1,
    };
  }

  /**
   * Finds interactive elements matching target text or description.
   */
  public static findElementsByText(
    elements: UIElement[],
    text: string,
    exact = false
  ): UIElement[] {
    const query = text.toLowerCase().trim();
    const results: UIElement[] = [];

    const searchNode = (elem: UIElement) => {
      const elemText = (elem.text || '').toLowerCase().trim();
      const elemDesc = (elem.contentDescription || '').toLowerCase().trim();

      const match = exact
        ? elemText === query || elemDesc === query
        : elemText.includes(query) || elemDesc.includes(query);

      if (match && elem.visible) {
        results.push(elem);
      }

      if (elem.children) {
        elem.children.forEach(searchNode);
      }
    };

    elements.forEach(searchNode);
    return results;
  }

  /**
   * Finds the interactive element enclosing given coordinates.
   */
  public static findElementAtCoordinates(
    elements: UIElement[],
    x: number,
    y: number
  ): UIElement | null {
    const flattened = this.flattenElements(elements);
    // Find smallest clickable element covering point
    let bestMatch: UIElement | null = null;
    let minArea = Infinity;

    for (const el of flattened) {
      const b = el.bounds;
      if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) {
        const area = (b.right - b.left) * (b.bottom - b.top);
        if (area < minArea) {
          minArea = area;
          bestMatch = el;
        }
      }
    }
    return bestMatch;
  }

  /**
   * Summarizes visible UI elements into a compact readable layout description
   * for prompt injection into the AI model.
   */
  public static formatElementsForPrompt(
    state: ScreenState,
    maxElements = 30
  ): string {
    const lines: string[] = [
      `Package: ${state.currentPackage}`,
      `Activity: ${state.currentActivity || 'Unknown'}`,
      `Resolution: ${state.dimensions.width}x${state.dimensions.height}`,
      `Vision Model Enabled: ${state.hasVisionSupport ? `Yes (${state.visionModelName || 'Active'})` : 'No (Accessibility Tree Mode)'}`,
      `Interactive Elements:`,
    ];

    const flattened = this.flattenElements(state.elements).filter(
      (e) => e.visible && (e.clickable || (e.text && e.text.trim().length > 0))
    );

    flattened.slice(0, maxElements).forEach((el, idx) => {
      const label = el.text
        ? `"${el.text}"`
        : el.contentDescription
        ? `[desc: "${el.contentDescription}"]`
        : `[id: ${el.resourceId || el.id}]`;
      const coords = `center=(${el.bounds.centerX},${el.bounds.centerY}) bounds=[${el.bounds.left},${el.bounds.top}-${el.bounds.right},${el.bounds.bottom}]`;
      const type = el.clickable ? '(clickable)' : '(text)';
      lines.push(`  ${idx + 1}. ${type} ${label} at ${coords}`);
    });

    if (flattened.length > maxElements) {
      lines.push(`  ...and ${flattened.length - maxElements} more elements.`);
    }

    return lines.join('\n');
  }

  /**
   * Flattens a recursive element tree.
   */
  public static flattenElements(elements: UIElement[]): UIElement[] {
    const list: UIElement[] = [];
    const traverse = (e: UIElement) => {
      list.push(e);
      if (e.children && e.children.length > 0) {
        e.children.forEach(traverse);
      }
    };
    elements.forEach(traverse);
    return list;
  }
}
