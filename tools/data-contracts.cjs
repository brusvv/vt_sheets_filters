'use strict';

/**
 * Explicit, source-inspected data contracts for the static dependency graph.
 *
 * These records are deliberately curated. The AST parser does not infer
 * semantic resource ownership from method names or Apps Script API strings.
 * Each entry points to a function whose implementation directly reads or
 * writes the named resource.
 */

const DATA_RESOURCES = [
  {
    id: 'resource:sheet:_FilterState:filter-visibility',
    label: '_FilterState · FilterState visibility (A:H)',
    kind: 'SPREADSHEET_STATE',
    subsystem: 'filtering',
    description: 'Per-sheet automatic filter visibility vectors and LastRow metadata.'
  },
  {
    id: 'resource:sheet:_FilterState:manual-state',
    label: '_FilterState · ManualState exclusions (J:Q)',
    kind: 'SPREADSHEET_STATE',
    subsystem: 'filtering',
    description: 'Per-sheet content-derived manual exclusion keys, duplicate counts and metadata.'
  },
  {
    id: 'resource:spreadsheet:physical-row-visibility',
    label: 'Spreadsheet · physical row visibility',
    kind: 'SPREADSHEET_UI_STATE',
    subsystem: 'spreadsheet',
    description: 'Actual user/filter hidden state of gameplay rows.'
  },
  {
    id: 'resource:spreadsheet:physical-column-visibility',
    label: 'Spreadsheet · physical column visibility',
    kind: 'SPREADSHEET_UI_STATE',
    subsystem: 'spreadsheet',
    description: 'Actual shown/hidden rank threshold columns.'
  },
  {
    id: 'resource:script-properties',
    label: 'Apps Script · Script Properties',
    kind: 'SCRIPT_PROPERTIES',
    subsystem: 'rankscroller',
    description: 'Project-wide Script Properties store; Rank Scroller uses Energy/options snapshots and rankDirty_* keys.'
  }
];

const DATA_CONTRACTS = [
  // FilterState: explicit persistence accessors.
  {type: 'READS', function: 'getPreviousVisibility', resource: 'resource:sheet:_FilterState:filter-visibility', file: 'filtering/filterState.gs', line: 321, evidence: 'Reads FilterState metadata and the saved per-row visibility vector.'},
  {type: 'READS', function: 'updateVisibleRowsState', resource: 'resource:sheet:_FilterState:filter-visibility', file: 'filtering/filterState.gs', line: 550, evidence: 'Reads the previous FilterState metadata before deciding whether to update it.'},
  {type: 'WRITES', function: 'updateVisibleRowsState', resource: 'resource:sheet:_FilterState:filter-visibility', file: 'filtering/filterState.gs', line: 550, evidence: 'Writes FilterState metadata and the changed visibility vector.'},

  // ManualState: content-keyed exclusions stored in the same hidden sheet.
  {type: 'READS', function: 'loadManualHiddenKeyCounts_', resource: 'resource:sheet:_FilterState:manual-state', file: 'filtering/manualState.gs', line: 70, evidence: 'Reads ManualState metadata and content-key rows into duplicate-aware counts.'},
  {type: 'READS', function: 'saveManualHiddenRows', resource: 'resource:sheet:_FilterState:filter-visibility', file: 'filtering/manualState.gs', line: 152, evidence: 'Reads FilterState metadata and visibility to exclude filter-hidden rows from manual capture.'},
  {type: 'READS', function: 'readSortVisibilityContext_', resource: 'resource:sheet:_FilterState:filter-visibility', file: 'sorting/sortVisibility.gs', line: 306, evidence: 'Reads FilterState metadata and the per-row visibility snapshot before constructing the sort context.'},
  {type: 'READS', function: 'readSortVisibilityContext_', resource: 'resource:sheet:_FilterState:manual-state', file: 'sorting/sortVisibility.gs', line: 306, evidence: 'Reads ManualState metadata and content keys before constructing the sort context.'},
  {type: 'READS', function: 'saveManualHiddenRows', resource: 'resource:sheet:_FilterState:manual-state', file: 'filtering/manualState.gs', line: 152, evidence: 'Reads the previous ManualState metadata and keys for safe replacement/rollback.'},
  {type: 'WRITES', function: 'saveManualHiddenRows', resource: 'resource:sheet:_FilterState:manual-state', file: 'filtering/manualState.gs', line: 152, evidence: 'Writes ManualState metadata and content-derived exclusion keys; attempts rollback on write failure.'},

  // Physical row visibility: read by resolvers/capture, written by row helpers.
  {type: 'READS', function: 'resolvePreviousPhysicalVisibility_', resource: 'resource:spreadsheet:physical-row-visibility', file: 'filtering/filterVisibility.gs', line: 130, evidence: 'Reads isRowHiddenByUser for manually hidden rows while reconstructing prior physical visibility.'},
  {type: 'READS', function: 'saveManualHiddenRows', resource: 'resource:spreadsheet:physical-row-visibility', file: 'filtering/manualState.gs', line: 152, evidence: 'Reads isRowHiddenByUser for rows that passed FilterState before saving manual exclusions.'},
  {type: 'READS', function: 'readSortVisibilityContext_', resource: 'resource:spreadsheet:physical-row-visibility', file: 'sorting/sortVisibility.gs', line: 306, evidence: 'Reads physical row visibility through Apps Script row methods or the optional Sheets API path.'},
  {type: 'WRITES', function: 'showRowsInGroups', resource: 'resource:spreadsheet:physical-row-visibility', file: 'filtering/rowVisibility.gs', line: 21, evidence: 'Calls Sheet.showRows for the selected row groups.'},
  {type: 'WRITES', function: 'hideRowsInGroups', resource: 'resource:spreadsheet:physical-row-visibility', file: 'filtering/rowVisibility.gs', line: 81, evidence: 'Calls Sheet.hideRows for the selected row groups.'},

  // Rank Scroller persistence and UI state.
  {type: 'READS', function: 'getRankScrollerProperties_', resource: 'resource:script-properties', file: 'rankscroller/rankScrollerState.gs', line: 21, evidence: 'Reads the Script Properties store with getProperties().'},
  {type: 'WRITES', function: 'saveRankScrollerProperties_', resource: 'resource:script-properties', file: 'rankscroller/rankScrollerState.gs', line: 36, evidence: 'Persists the supplied Rank Scroller property snapshot with setProperties().'},
  {type: 'WRITES', function: 'markRankSheetDirtyLocked_', resource: 'resource:script-properties', file: 'rankscroller/rankScrollerState.gs', line: 107, evidence: 'Writes one rankDirty_* key with setProperty().'},
  {type: 'WRITES', function: 'markAllRankSheetsDirtyLocked_', resource: 'resource:script-properties', file: 'rankscroller/rankScrollerState.gs', line: 143, evidence: 'Writes the per-sheet rankDirty_* keys with setProperties().'},
  {type: 'WRITES', function: 'showRankScrollerColumns_', resource: 'resource:spreadsheet:physical-column-visibility', file: 'rankscroller/rankScrollerVisibility.gs', line: 36, evidence: 'Hides the configured threshold range and shows the selected Rank Scroller window.'},
  {type: 'WRITES', function: 'showRankScrollerTierColumns_', resource: 'resource:spreadsheet:physical-column-visibility', file: 'rankscroller/rankScrollerVisibility.gs', line: 114, evidence: 'Hides the threshold range and shows validated tier column groups.'}
];

module.exports = {DATA_RESOURCES, DATA_CONTRACTS};
