import { useEffect } from 'react';
import type { EditorTool } from '../../stores/workspace.store';

type ToolDef = {
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: string;
  title: string;
};

const TOOLS: readonly ToolDef[] = [
  { id: 'select', label: 'Cursor', shortcut: 'V', icon: '↖', title: 'Select cuboid (V / Esc)' },
  { id: 'draw', label: 'Draw', shortcut: 'N', icon: '⊞', title: 'Draw new 3D cuboid on point cloud (N or Double-click)' },
  { id: 'translate', label: 'Move', shortcut: 'W', icon: '✥', title: 'Translate cuboid in 3D (W)' },
  { id: 'rotate', label: 'Yaw', shortcut: 'E', icon: '↻', title: 'Rotate cuboid yaw around +Z (E)' },
  { id: 'scale', label: 'Resize', shortcut: 'S', icon: '⤢', title: 'Resize cuboid L/W/H (S)' },
  { id: 'recenter', label: 'Center', shortcut: 'C', icon: '⌖', title: 'Click point cloud to re-center selected cuboid (C)' },
];

export function ControlsSidebar({
  activeTool,
  hasSelection,
  canSpawnQuickBox,
  frameStep = 4,
  onSelectTool,
  onQuickSpawnBox,
  onFocusSelected,
  onResetCamera,
  onStepFrame,
  onConfirmKeyframeShortcut,
  onUndoDraft,
  onRedoDraft,
  onTogglePlaying,
  onCycleTrack,
  onToggleHideSelected,
  onToggleLockSelected,
  onToggleShortcutsHelp,
}: {
  activeTool: EditorTool;
  hasSelection: boolean;
  canSpawnQuickBox: boolean;
  frameStep?: number;
  onSelectTool: (tool: EditorTool) => void;
  onQuickSpawnBox: () => void;
  onFocusSelected: () => void;
  onResetCamera: () => void;
  onStepFrame: (delta: number) => void;
  onConfirmKeyframeShortcut: () => void;
  onUndoDraft?: () => void;
  onRedoDraft?: () => void;
  onTogglePlaying?: () => void;
  onCycleTrack?: (direction: 1 | -1) => void;
  onToggleHideSelected?: () => void;
  onToggleLockSelected?: () => void;
  onToggleShortcutsHelp?: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      // CVAT Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z Draft Undo & Redo
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === 'z' && !event.shiftKey) {
          event.preventDefault();
          onUndoDraft?.();
          return;
        }
        if (lower === 'y' || (lower === 'z' && event.shiftKey)) {
          event.preventDefault();
          onRedoDraft?.();
          return;
        }
        return;
      }
      if (event.altKey) return;

      if (event.key === 'Tab' && onCycleTrack && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        onCycleTrack(event.shiftKey ? -1 : 1);
        return;
      }

      if (event.key === '?' || event.key === 'F1') {
        event.preventDefault();
        onToggleShortcutsHelp?.();
        return;
      }

      if (event.key === ' ' && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        onTogglePlaying?.();
        return;
      }

      switch (event.key.toLowerCase()) {
        case 'escape':
        case 'v':
          onSelectTool('select');
          break;
        case 'n':
          event.preventDefault();
          onSelectTool('draw');
          break;
        case 'w':
          onSelectTool('translate');
          break;
        case 'e':
          onSelectTool('rotate');
          break;
        case 's':
          onSelectTool('scale');
          break;
        case 'c':
          onSelectTool('recenter');
          break;
        case 'f':
          if (hasSelection) onFocusSelected();
          break;
        case '0':
          onResetCamera();
          break;
        case 'a':
        case 'arrowleft':
          event.preventDefault();
          onStepFrame(-1);
          break;
        case 'd':
        case 'arrowright':
          event.preventDefault();
          onStepFrame(1);
          break;
        case '[':
          event.preventDefault();
          onStepFrame(-frameStep);
          break;
        case ']':
          event.preventDefault();
          onStepFrame(frameStep);
          break;
        case 'h':
          if (hasSelection) onToggleHideSelected?.();
          break;
        case 'l':
          if (hasSelection) onToggleLockSelected?.();
          break;
        case 'k':
          if (hasSelection) {
            event.preventDefault();
            onConfirmKeyframeShortcut();
          }
          break;
        default:
          break;
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    frameStep,
    hasSelection,
    onConfirmKeyframeShortcut,
    onCycleTrack,
    onFocusSelected,
    onRedoDraft,
    onResetCamera,
    onSelectTool,
    onStepFrame,
    onToggleHideSelected,
    onToggleLockSelected,
    onTogglePlaying,
    onToggleShortcutsHelp,
    onUndoDraft,
  ]);

  return (
    <nav className="cvat-controls-bar" aria-label="3D annotation tools">
      {TOOLS.map((tool) => (
        <button
          key={tool.id}
          type="button"
          className={`cvat-tool-btn${activeTool === tool.id ? ' is-active' : ''}`}
          aria-label={tool.label}
          aria-pressed={activeTool === tool.id}
          title={tool.title}
          onClick={() => onSelectTool(tool.id)}
        >
          <span className="cvat-tool-icon" aria-hidden="true">{tool.icon}</span>
          <span className="cvat-tool-name">{tool.label}</span>
          <kbd>{tool.shortcut}</kbd>
        </button>
      ))}
      <hr className="cvat-tool-divider" />
      <button
        type="button"
        className="cvat-tool-btn cvat-tool-spawn"
        aria-label="New Cuboid"
        title="Spawn new cuboid draft in front of LiDAR"
        disabled={!canSpawnQuickBox}
        onClick={onQuickSpawnBox}
      >
        <span className="cvat-tool-icon" aria-hidden="true">＋</span>
        <span className="cvat-tool-name">Add Box</span>
      </button>
      <button
        type="button"
        className="cvat-tool-btn"
        aria-label="Focus cuboid"
        title="Focus 3D camera on selected cuboid (F)"
        disabled={!hasSelection}
        onClick={onFocusSelected}
      >
        <span className="cvat-tool-icon" aria-hidden="true">◎</span>
        <span className="cvat-tool-name">Focus</span>
        <kbd>F</kbd>
      </button>
      <button
        type="button"
        className="cvat-tool-btn"
        aria-label="Reset 3D view"
        title="Reset 3D camera overview (0)"
        onClick={onResetCamera}
      >
        <span className="cvat-tool-icon" aria-hidden="true">⟲</span>
        <span className="cvat-tool-name">Reset</span>
        <kbd>0</kbd>
      </button>
    </nav>
  );
}
