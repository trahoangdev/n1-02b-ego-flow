import { useState } from 'react';
import type { ColorByMode } from '../cuboid/cuboid.utils';
import type { PointColorMode } from '../../shared/geometry/pointcloud';
import type { OrientationVisibility } from '../../stores/workspace.store';

export function AppearancePanel({
  colorBy,
  pointColorMode,
  pointSize,
  shapeOpacity,
  selectedShapeOpacity,
  outlinedBorders,
  orientationAxes,
  focusedObjectPadding,
  showCameraFrustums,
  showLabels,
  wireframeOnly,
  onChangeColorBy,
  onChangePointColorMode,
  onChangePointSize,
  onChangeShapeOpacity,
  onChangeSelectedShapeOpacity,
  onToggleOutlinedBorders,
  onChangeOrientationAxis,
  onChangeFocusedObjectPadding,
  onToggleCameraFrustums,
  onToggleShowLabels,
  onToggleWireframeOnly,
}: {
  colorBy: ColorByMode;
  pointColorMode: PointColorMode;
  pointSize: number;
  shapeOpacity: number;
  selectedShapeOpacity: number;
  outlinedBorders: boolean;
  orientationAxes: OrientationVisibility;
  focusedObjectPadding: number;
  showCameraFrustums: boolean;
  showLabels: boolean;
  wireframeOnly: boolean;
  onChangeColorBy: (mode: ColorByMode) => void;
  onChangePointColorMode: (mode: PointColorMode) => void;
  onChangePointSize: (size: number) => void;
  onChangeShapeOpacity: (opacity: number) => void;
  onChangeSelectedShapeOpacity: (opacity: number) => void;
  onToggleOutlinedBorders: () => void;
  onChangeOrientationAxis: (axis: keyof OrientationVisibility, visible: boolean) => void;
  onChangeFocusedObjectPadding: (padding: number) => void;
  onToggleCameraFrustums: () => void;
  onToggleShowLabels: () => void;
  onToggleWireframeOnly: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <section className="panel sidebar-section" aria-label="Appearance settings">
      <header className="section-header">
        <h2>
          Appearance <span>CVAT 3D display</span>
        </h2>
        <button
          type="button"
          className="btn-ghost btn-xs"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? 'Expand' : 'Collapse'}
        </button>
      </header>

      {!collapsed && (
        <div className="appearance-body">
          <div className="detail-row">
            <label htmlFor="appearance-color-by">Color cuboids by</label>
            <select
              id="appearance-color-by"
              aria-label="Color cuboids by"
              value={colorBy}
              onChange={(e) => onChangeColorBy(e.target.value as ColorByMode)}
            >
              <option value="source">Source (KF / Interp / Preview)</option>
              <option value="class">Class / Label</option>
              <option value="instance">Instance / Track ID</option>
            </select>
          </div>

          <div className="detail-row">
            <label htmlFor="appearance-point-color">Point cloud color</label>
            <select
              id="appearance-point-color"
              aria-label="Point cloud color"
              value={pointColorMode}
              onChange={(e) => onChangePointColorMode(e.target.value as PointColorMode)}
            >
              <option value="height">Height (Z elevation)</option>
              <option value="intensity">Reflectance intensity</option>
              <option value="uniform">Uniform cyan</option>
            </select>
          </div>

          <div className="appearance-sliders">
            <label>
              <span>Point size ({pointSize.toFixed(2)})</span>
              <input
                aria-label="Appearance point size"
                type="range"
                min="0.03"
                max="0.28"
                step="0.01"
                value={pointSize}
                onChange={(e) => onChangePointSize(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Opacity ({Math.round(shapeOpacity * 100)}%)</span>
              <input
                aria-label="Cuboid opacity"
                type="range"
                min="0"
                max="0.7"
                step="0.02"
                value={shapeOpacity}
                onChange={(e) => onChangeShapeOpacity(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Selected opacity ({Math.round(selectedShapeOpacity * 100)}%)</span>
              <input
                aria-label="Selected cuboid opacity"
                type="range"
                min="0.06"
                max="0.85"
                step="0.02"
                value={selectedShapeOpacity}
                onChange={(e) => onChangeSelectedShapeOpacity(Number(e.target.value))}
              />
            </label>
            <label>
              <span>Ortho padding ({focusedObjectPadding.toFixed(1)}×)</span>
              <input
                aria-label="Orthographic padding"
                type="range"
                min="1.3"
                max="4.0"
                step="0.1"
                value={focusedObjectPadding}
                onChange={(e) => onChangeFocusedObjectPadding(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="appearance-checks">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={outlinedBorders}
                onChange={onToggleOutlinedBorders}
              />
              Outlined
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={showLabels} onChange={onToggleShowLabels} />
              3D Labels
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={wireframeOnly} onChange={onToggleWireframeOnly} />
              Wireframe
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={showCameraFrustums}
                onChange={onToggleCameraFrustums}
              />
              6-Cam 3D FOV
            </label>
          </div>

          <div className="appearance-checks">
            <span className="axes-title">Orientation axes:</span>
            {(['x', 'y', 'z'] as const).map((ax) => (
              <label key={ax} className="checkbox-inline">
                <input
                  type="checkbox"
                  aria-label={`Show ${ax.toUpperCase()} axis`}
                  checked={orientationAxes[ax]}
                  onChange={(e) => onChangeOrientationAxis(ax, e.target.checked)}
                />
                +{ax.toUpperCase()}
              </label>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
