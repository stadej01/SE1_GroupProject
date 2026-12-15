// Markup for the graph editing toolbar. main.tsx wires up the behaviour.
// Every container here is flex or grid, so the indentation adds no visible
// space. Keep empty elements empty: `.field-error:empty` hides them.

const newNodeMenu = `
<details class="toolbar-menu new-node-menu">
  <summary id="new-graph-node" class="btn btn-sm">+ New node</summary>
  <div class="toolbar-panel"></div>
</details>`;

const startingNodeMenu = `
<details class="toolbar-menu starting-node-picker">
  <summary id="starting-node-summary" data-short="Start" title="Starting nodes">Starting nodes (none)</summary>
  <fieldset id="starting-node-list" class="toolbar-panel">
    <legend>Select conversation entry nodes</legend>
  </fieldset>
</details>`;

const connectionsMenu = `
<details class="toolbar-menu">
  <summary id="connections-summary" data-short="Links" title="Connections">Connections (0)</summary>
  <div class="toolbar-panel connections-panel">
    <label>From
      <input id="connection-from" class="input" list="graph-node-options"
        aria-label="Connection source node" placeholder="Filter node IDs" autocomplete="off">
    </label>
    <label>To
      <input id="connection-to" class="input" list="graph-node-options"
        aria-label="Connection target node" placeholder="Filter node IDs" autocomplete="off">
    </label>
    <datalist id="graph-node-options"></datalist>

    <label class="panel-row">Type
      <select id="connection-kind" class="input">
        <option value="choice">Player choice</option>
        <option value="jump">Automatic jump</option>
        <option value="midJump">Mid-dialogue jump</option>
      </select>
    </label>
    <label class="panel-row" id="connection-label-row">Choice text
      <input id="connection-label" class="input" value="Continue" autocomplete="off" aria-describedby="connection-error">
    </label>
    <label class="panel-row">Condition
      <input id="connection-condition" class="input" placeholder="Optional, e.g. gold >= 50" autocomplete="off" aria-describedby="connection-error">
    </label>
    <p id="connection-error" class="field-error panel-row" aria-live="polite"></p>
    <button type="button" id="add-graph-connection" class="btn btn-dark btn-sm panel-row">+ Connect nodes</button>

    <hr class="panel-row">

    <label class="panel-row">Connections
      <select id="connection-delete" class="input" aria-label="Select connection to delete" data-empty="No connections yet"></select>
    </label>
    <button type="button" id="delete-graph-connection" class="btn btn-danger-quiet btn-sm panel-row">Delete connection</button>
  </div>
</details>`;

const continuityButton = `
<button type="button" id="check-continuity-button" class="btn btn-sm" data-short="Check" title="Check continuity">Check continuity</button>`;

const viewMenu = `
<details class="toolbar-menu view-menu">
  <summary id="view-summary">View</summary>
  <div class="toolbar-panel view-panel">
    <label>Layout
      <select id="graph-layout" class="input">
        <option value="horizontal">Horizontal</option>
        <option value="vertical">Vertical</option>
      </select>
    </label>
    <label class="checkbox-row"><input type="checkbox" id="rotate-edge-labels"> Rotate connector text 90°</label>
  </div>
</details>`;

export const GRAPH_TOOLBAR_HTML = [newNodeMenu, startingNodeMenu, connectionsMenu, continuityButton, viewMenu].join("");
