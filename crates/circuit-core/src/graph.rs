use crate::bjt::BjtModelParams;
use crate::diode::DiodeModelParams;
use crate::mosfet::MosfetModelParams;
use crate::types::{Diagnostic, DiagnosticCode, DiagnosticSeverity, ModelFidelity};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRef {
    pub component_id: String,
    pub pin_id: String,
}

impl TerminalRef {
    pub fn new(component_id: impl Into<String>, pin_id: impl Into<String>) -> Self {
        Self {
            component_id: component_id.into(),
            pin_id: pin_id.into(),
        }
    }

    pub fn key(&self) -> String {
        format!("{}:{}", self.component_id, self.pin_id)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BreadboardKind {
    /// 400-point breadboard: 30 columns, continuous T-/T+/B+/B- rails.
    Bb400,
    /// 830-point breadboard: 63 columns, power rails split between cols 1..=30 and 31..=63.
    Bb830,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RailSegmentation {
    Continuous,
    CenterSplit { split_after_col: u32 },
    Segments { ranges: Vec<(u32, u32)> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BreadboardProfile {
    pub columns: u32,
    pub rail_segmentation: RailSegmentation,
    #[serde(default)]
    pub rail_overrides: BTreeMap<String, RailSegmentation>,
    #[serde(default)]
    pub custom_groups: Vec<Vec<String>>,
}

impl BreadboardProfile {
    pub fn standard_400() -> Self {
        Self {
            columns: 30,
            rail_segmentation: RailSegmentation::Continuous,
            rail_overrides: BTreeMap::new(),
            custom_groups: Vec::new(),
        }
    }

    pub fn standard_830_split() -> Self {
        Self {
            columns: 63,
            rail_segmentation: RailSegmentation::CenterSplit { split_after_col: 30 },
            rail_overrides: BTreeMap::new(),
            custom_groups: Vec::new(),
        }
    }

    pub fn standard_830_continuous() -> Self {
        Self {
            columns: 63,
            rail_segmentation: RailSegmentation::Continuous,
            rail_overrides: BTreeMap::new(),
            custom_groups: Vec::new(),
        }
    }
}

impl BreadboardKind {
    pub fn default_profile(self) -> BreadboardProfile {
        match self {
            BreadboardKind::Bb400 => BreadboardProfile::standard_400(),
            BreadboardKind::Bb830 => BreadboardProfile::standard_830_split(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WireKind {
    /// Ideal copper wire merged via Union-Find into a single electrical node.
    /// Does NOT allocate a 0V MNA branch variable (avoids redundant loop singularities).
    Ideal,
    /// Physical jumper/trace with explicit resistance R_wire (Ohms).
    /// Current I_wire = (V_from - V_to) / R_wire is always uniquely identifiable.
    Resistive { resistance_ohms: f64 },
    /// Selective 0V ideal voltage-source branch adding an explicit MNA current unknown.
    /// Fails with InconsistentVoltageConstraint if placed in a redundant ideal voltage loop.
    CurrentProbe,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wire {
    pub id: String,
    pub from: TerminalRef,
    pub to: TerminalRef,
    pub kind: WireKind,
}

fn default_r_cold_ohms() -> f64 {
    0.05
}
fn default_r_on_ohms() -> f64 {
    0.01
}
fn default_r_pri_ohms() -> f64 {
    20.0
}
fn default_r_sec_ohms() -> f64 {
    2.5
}
fn default_r_mag_ohms() -> f64 {
    12000.0
}
fn default_iso_bleed_ohms() -> f64 {
    1.0e7
}
fn default_ct_pri_ohms() -> f64 {
    0.005
}
fn default_ct_sec_ohms() -> f64 {
    40.0
}
fn default_ct_open_ohms() -> f64 {
    1.0e5
}
fn default_one() -> f64 {
    1.0
}
fn default_buck_rout_ohms() -> f64 {
    0.05
}
fn default_buck_iq_a() -> f64 {
    0.001
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ComponentKind {
    Ground,
    Breadboard {
        kind: BreadboardKind,
        #[serde(default)]
        profile: Option<BreadboardProfile>,
    },
    Resistor {
        resistance_ohms: f64,
    },
    Potentiometer {
        total_resistance_ohms: f64,
        /// Fractional wiper position in [0.0, 1.0]: 0.0 -> at pin "a", 1.0 -> at pin "b".
        wiper_position: f64,
        /// Minimum end-stop resistance (Ohms) to avoid singular 0-Ohm degenerate end positions.
        end_resistance_ohms: f64,
    },
    VoltageSource {
        voltage_v: f64,
        internal_resistance_ohms: Option<f64>,
    },
    AcVoltageSource {
        v_rms: f64,
        freq_hz: f64,
        #[serde(default)]
        phase_deg: f64,
        #[serde(default)]
        dc_offset_v: f64,
        #[serde(default)]
        internal_resistance_ohms: Option<f64>,
    },
    CurrentSource {
        /// Current flowing out of `pos` (injected from `neg` to `pos`) in Amperes.
        current_a: f64,
    },
    Capacitor {
        capacitance_f: f64,
        initial_voltage_v: f64,
    },
    Inductor {
        inductance_h: f64,
        #[serde(default)]
        series_resistance_ohms: f64,
        #[serde(default)]
        initial_current_a: f64,
    },
    Fuse {
        rating_a: f64,
        i2t_melt_a2s: f64,
        #[serde(default = "default_r_cold_ohms")]
        r_cold_ohms: f64,
        #[serde(default)]
        blown: bool,
    },
    SpstSwitch {
        closed: bool,
        r_on_ohms: f64,
    },
    DpstSwitch {
        closed: bool,
        #[serde(default = "default_r_on_ohms")]
        r_on_ohms: f64,
    },
    PushButton {
        pressed: bool,
        r_on_ohms: f64,
    },
    Transformer {
        turns_ratio: f64,
        #[serde(default = "default_r_pri_ohms")]
        r_pri_ohms: f64,
        #[serde(default = "default_r_sec_ohms")]
        r_sec_ohms: f64,
        #[serde(default = "default_r_mag_ohms")]
        r_mag_ohms: f64,
        #[serde(default = "default_iso_bleed_ohms")]
        isolation_bleed_ohms: f64,
    },
    CurrentTransformer {
        turns_ratio: f64,
        #[serde(default = "default_ct_pri_ohms")]
        r_pri_ohms: f64,
        #[serde(default = "default_ct_sec_ohms")]
        r_sec_ohms: f64,
        #[serde(default = "default_ct_open_ohms")]
        r_clamp_open_ohms: f64,
        #[serde(default = "default_one")]
        polarity_sign: f64,
        #[serde(default)]
        cancelled: bool,
        #[serde(default = "default_iso_bleed_ohms")]
        isolation_bleed_ohms: f64,
    },
    BuckRegulator {
        v_out_v: f64,
        v_in_min_v: f64,
        v_in_max_v: f64,
        efficiency: f64,
        #[serde(default = "default_buck_rout_ohms")]
        r_out_ohms: f64,
        #[serde(default = "default_buck_iq_a")]
        quiescent_a: f64,
        #[serde(default)]
        destroyed: bool,
    },
    Diode {
        params: DiodeModelParams,
    },
    Led {
        params: DiodeModelParams,
    },
    ZenerDiode {
        params: DiodeModelParams,
    },
    TvsDiode {
        params: DiodeModelParams,
    },
    Bjt {
        params: BjtModelParams,
    },
    Mosfet {
        params: MosfetModelParams,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Component {
    pub id: String,
    pub kind: ComponentKind,
}

impl Component {
    pub fn new(id: impl Into<String>, kind: ComponentKind) -> Self {
        Self {
            id: id.into(),
            kind,
        }
    }

    pub fn fidelity(&self) -> ModelFidelity {
        match &self.kind {
            ComponentKind::Ground
            | ComponentKind::Breadboard { .. }
            | ComponentKind::Resistor { .. }
            | ComponentKind::Potentiometer { .. }
            | ComponentKind::VoltageSource { .. }
            | ComponentKind::AcVoltageSource { .. }
            | ComponentKind::CurrentSource { .. }
            | ComponentKind::Capacitor { .. }
            | ComponentKind::Inductor { .. }
            | ComponentKind::SpstSwitch { .. }
            | ComponentKind::DpstSwitch { .. }
            | ComponentKind::Transformer { .. }
            | ComponentKind::CurrentTransformer { .. }
            | ComponentKind::PushButton { .. } => ModelFidelity::Ideal,
            ComponentKind::Fuse { .. }
            | ComponentKind::BuckRegulator { .. } => ModelFidelity::SimplifiedBehavioral,
            ComponentKind::Diode { .. }
            | ComponentKind::Led { .. }
            | ComponentKind::ZenerDiode { .. }
            | ComponentKind::TvsDiode { .. }
            | ComponentKind::Bjt { .. }
            | ComponentKind::Mosfet { .. } => ModelFidelity::NonlinearElectrical,
        }
    }

    pub fn declared_pins(&self) -> Vec<&'static str> {
        match &self.kind {
            ComponentKind::Ground => vec!["gnd"],
            ComponentKind::Breadboard { .. } => Vec::new(),
            ComponentKind::Resistor { .. }
            | ComponentKind::Inductor { .. }
            | ComponentKind::Fuse { .. }
            | ComponentKind::SpstSwitch { .. }
            | ComponentKind::PushButton { .. } => vec!["a", "b"],
            ComponentKind::DpstSwitch { .. } => vec!["a1", "b1", "a2", "b2"],
            ComponentKind::Transformer { .. }
            | ComponentKind::CurrentTransformer { .. } => vec!["p1", "p2", "s1", "s2"],
            ComponentKind::BuckRegulator { .. } => vec!["vin", "gnd", "vout"],
            ComponentKind::Potentiometer { .. } => vec!["a", "wiper", "b"],
            ComponentKind::VoltageSource { .. }
            | ComponentKind::AcVoltageSource { .. }
            | ComponentKind::CurrentSource { .. }
            | ComponentKind::Capacitor { .. } => vec!["pos", "neg"],
            ComponentKind::Diode { .. }
            | ComponentKind::Led { .. }
            | ComponentKind::ZenerDiode { .. }
            | ComponentKind::TvsDiode { .. } => vec!["anode", "cathode"],
            ComponentKind::Bjt { .. } => vec!["collector", "base", "emitter"],
            ComponentKind::Mosfet { params } => {
                if params.body_tied_to_source {
                    vec!["gate", "drain", "source"]
                } else {
                    vec!["gate", "drain", "source", "body"]
                }
            }
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircuitGraph {
    pub components: Vec<Component>,
    pub wires: Vec<Wire>,
}

/// Maps a breadboard terminal pin ID (e.g., `"j:4"`, `"T+:14"`, `"a:35"`) to its internal
/// conductive strip/rail group name, strictly by logical breadboard rules—never by visual proximity.
pub fn breadboard_internal_group(
    board_id: &str,
    kind: BreadboardKind,
    pin_id: &str,
) -> Option<String> {
    breadboard_internal_group_for_profile(board_id, &kind.default_profile(), pin_id)
}

/// Maps a breadboard terminal pin ID (e.g., `"j:4"`, `"T+:14"`, `"a:35"`) to its internal
/// conductive strip/rail group name using an explicit physical `BreadboardProfile`.
pub fn breadboard_internal_group_for_profile(
    board_id: &str,
    profile: &BreadboardProfile,
    pin_id: &str,
) -> Option<String> {
    let mut parts = pin_id.split(':');
    let row = parts.next()?;
    let col_str = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let col: u32 = col_str.parse().ok()?;
    if col < 1 || col > profile.columns {
        return None;
    }

    match row {
        "T-" | "T+" | "B+" | "B-" => {
            let seg = profile
                .rail_overrides
                .get(row)
                .unwrap_or(&profile.rail_segmentation);
            let seg_label = match seg {
                RailSegmentation::Continuous => "all".to_string(),
                RailSegmentation::CenterSplit { split_after_col } => {
                    if col <= *split_after_col {
                        "L".to_string()
                    } else {
                        "R".to_string()
                    }
                }
                RailSegmentation::Segments { ranges } => {
                    let idx = ranges
                        .iter()
                        .position(|&(start, end)| col >= start && col <= end)?;
                    format!("S{idx}")
                }
            };
            Some(format!("{board_id}:rail:{row}:{seg_label}"))
        }
        "j" | "i" | "h" | "g" | "f" => Some(format!("{board_id}:top:{col}")),
        "e" | "d" | "c" | "b" | "a" => Some(format!("{board_id}:bot:{col}")),
        _ => None,
    }
}

#[derive(Debug, Default)]
struct UnionFind {
    parent: HashMap<String, String>,
}

impl UnionFind {
    fn find(&mut self, x: &str) -> String {
        if !self.parent.contains_key(x) {
            self.parent.insert(x.to_string(), x.to_string());
            return x.to_string();
        }
        let mut root = x.to_string();
        while let Some(p) = self.parent.get(&root) {
            if p == &root {
                break;
            }
            root = p.clone();
        }
        let mut cur = x.to_string();
        while cur != root {
            let nxt = self.parent.get(&cur).cloned().unwrap_or_else(|| root.clone());
            self.parent.insert(cur, root.clone());
            cur = nxt;
        }
        root
    }

    fn union(&mut self, a: &str, b: &str) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra != rb {
            self.parent.insert(ra, rb);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiodeDeviceKind {
    Standard,
    Led,
    Zener,
    Tvs,
}

#[derive(Debug, Clone)]
pub enum CompiledElement {
    Resistor {
        component_id: String,
        a: usize,
        b: usize,
        resistance_ohms: f64,
    },
    Potentiometer {
        component_id: String,
        a: usize,
        wiper: usize,
        b: usize,
        r_aw: f64,
        r_wb: f64,
    },
    IdealVoltageSource {
        component_id: String,
        pos: usize,
        neg: usize,
        voltage_v: f64,
        vsrc_idx: usize,
    },
    PracticalVoltageSource {
        component_id: String,
        pos: usize,
        neg: usize,
        internal_node: usize,
        voltage_v: f64,
        internal_resistance_ohms: f64,
        vsrc_idx: usize,
    },
    AcVoltageSource {
        component_id: String,
        pos: usize,
        neg: usize,
        internal_node: Option<usize>,
        v_rms: f64,
        freq_hz: f64,
        phase_deg: f64,
        dc_offset_v: f64,
        internal_resistance_ohms: Option<f64>,
        vsrc_idx: usize,
    },
    CurrentSource {
        component_id: String,
        pos: usize,
        neg: usize,
        current_a: f64,
    },
    Capacitor {
        component_id: String,
        pos: usize,
        neg: usize,
        capacitance_f: f64,
        initial_voltage_v: f64,
    },
    Inductor {
        component_id: String,
        a: usize,
        b: usize,
        int_node: usize,
        inductance_h: f64,
        series_resistance_ohms: f64,
        initial_current_a: f64,
    },
    Fuse {
        component_id: String,
        a: usize,
        b: usize,
        rating_a: f64,
        i2t_melt_a2s: f64,
        r_cold_ohms: f64,
        blown: bool,
    },
    Switch {
        component_id: String,
        a: usize,
        b: usize,
        closed: bool,
        r_on_ohms: f64,
        is_push_button: bool,
    },
    DpstSwitch {
        component_id: String,
        a1: usize,
        b1: usize,
        a2: usize,
        b2: usize,
        closed: bool,
        r_on_ohms: f64,
    },
    Transformer {
        component_id: String,
        p1: usize,
        p2: usize,
        s1: usize,
        s2: usize,
        turns_ratio: f64,
        r_pri_ohms: f64,
        r_sec_ohms: f64,
        r_mag_ohms: f64,
        isolation_bleed_ohms: f64,
        vsrc_idx: usize,
    },
    CurrentTransformer {
        component_id: String,
        p1: usize,
        p2: usize,
        s1: usize,
        s2: usize,
        sec_int: usize,
        turns_ratio: f64,
        r_pri_ohms: f64,
        r_sec_ohms: f64,
        r_clamp_open_ohms: f64,
        polarity_sign: f64,
        cancelled: bool,
        isolation_bleed_ohms: f64,
    },
    BuckRegulator {
        component_id: String,
        vin: usize,
        gnd: usize,
        vout: usize,
        v_out_v: f64,
        v_in_min_v: f64,
        v_in_max_v: f64,
        efficiency: f64,
        r_out_ohms: f64,
        quiescent_a: f64,
        destroyed: bool,
        vsrc_idx: usize,
    },
    Diode {
        component_id: String,
        anode: usize,
        cathode: usize,
        internal_node: usize,
        params: DiodeModelParams,
        device_kind: DiodeDeviceKind,
    },
    Bjt {
        component_id: String,
        c: usize,
        b: usize,
        e: usize,
        c_int: usize,
        b_int: usize,
        e_int: usize,
        params: BjtModelParams,
    },
    Mosfet {
        component_id: String,
        g: usize,
        d: usize,
        s: usize,
        body: usize,
        d_int: usize,
        s_int: usize,
        bd_int: usize,
        params: MosfetModelParams,
    },
    ResistiveWire {
        wire_id: String,
        from: usize,
        to: usize,
        resistance_ohms: f64,
    },
    CurrentProbeWire {
        wire_id: String,
        from: usize,
        to: usize,
        vsrc_idx: usize,
    },
}

#[derive(Debug, Clone)]
pub struct CompiledCircuit {
    /// Total electrical nodes including Node 0 (Ground). Non-ground nodes are 1..num_nodes.
    pub num_nodes: usize,
    /// Number of independent voltage-source current unknowns (ideal V sources + CurrentProbes).
    pub num_vsrc: usize,
    pub has_fatal_errors: bool,
    pub diagnostics: Vec<Diagnostic>,
    pub terminal_nodes: BTreeMap<String, usize>,
    pub elements: Vec<CompiledElement>,
    /// Wire IDs merged by Union-Find (`WireKind::Ideal`) whose individual currents are not
    /// uniquely identifiable in general topologies without probes or physical wire resistance.
    pub ideal_wire_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
pub enum CompilationMode {
    Dc,
    TransientInitClamp,
    TransientStep,
}

/// Compiles the authoritative `CircuitGraph` into canonical MNA nodes, branches, and diagnostics.
pub fn compile_graph(graph: &CircuitGraph, mode: CompilationMode) -> CompiledCircuit {
    let mut diagnostics = Vec::new();
    let mut has_fatal_errors = false;

    let mut breadboards: HashMap<String, BreadboardProfile> = HashMap::new();
    let mut ground_terminals: Vec<String> = Vec::new();

    for comp in &graph.components {
        match &comp.kind {
            ComponentKind::Breadboard { kind, profile } => {
                breadboards.insert(
                    comp.id.clone(),
                    profile.clone().unwrap_or_else(|| kind.default_profile()),
                );
            }
            ComponentKind::Ground => {
                ground_terminals.push(format!("{}:gnd", comp.id));
            }
            _ => {}
        }
    }

    let resolve_group = |t: &TerminalRef| -> String {
        if let Some(profile) = breadboards.get(&t.component_id) {
            if let Some(grp) =
                breadboard_internal_group_for_profile(&t.component_id, profile, &t.pin_id)
            {
                return grp;
            }
        }
        t.key()
    };

    let mut uf = UnionFind::default();

    // Apply custom internal breadboard connectivity groups declared in profiles
    for (board_id, profile) in &breadboards {
        for group_pins in &profile.custom_groups {
            if let Some(first_pin) = group_pins.first() {
                let first_grp = resolve_group(&TerminalRef::new(board_id, first_pin));
                for pin in group_pins.iter().skip(1) {
                    let grp = resolve_group(&TerminalRef::new(board_id, pin));
                    uf.union(&first_grp, &grp);
                }
            }
        }
    }

    // Canonicalize all ground terminals together
    if let Some(first_gnd) = ground_terminals.first() {
        for g in ground_terminals.iter().skip(1) {
            uf.union(first_gnd, g);
        }
    }

    // Track pin connectivity count to catch disconnected pins
    let mut connected_pin_counts: HashMap<String, usize> = HashMap::new();
    for w in &graph.wires {
        *connected_pin_counts.entry(w.from.key()).or_insert(0) += 1;
        *connected_pin_counts.entry(w.to.key()).or_insert(0) += 1;
    }

    // Merge ideal copper wires via Union-Find
    let mut ideal_wire_ids = Vec::new();
    for w in &graph.wires {
        let g_from = resolve_group(&w.from);
        let g_to = resolve_group(&w.to);
        if matches!(w.kind, WireKind::Ideal) {
            uf.union(&g_from, &g_to);
            ideal_wire_ids.push(w.id.clone());
        }
    }

    let ground_root = ground_terminals.first().map(|g| uf.find(g));
    if ground_root.is_none() {
        has_fatal_errors = true;
        diagnostics.push(Diagnostic {
            code: DiagnosticCode::FloatingNode,
            severity: DiagnosticSeverity::Error,
            message: "No Ground reference component exists in the circuit.".to_string(),
            component_id: None,
            node_id: None,
        });
    }

    // Assign deterministic integer Node IDs (0 = Ground, 1.. = non-ground nodes)
    let mut root_to_node: HashMap<String, usize> = HashMap::new();
    if let Some(ref gr) = ground_root {
        root_to_node.insert(gr.clone(), 0);
    }
    let mut next_node = 1usize;

    let mut alloc_group_node = |group: &str| -> usize {
        let root = uf.find(group);
        if let Some(&id) = root_to_node.get(&root) {
            return id;
        }
        let id = next_node;
        next_node += 1;
        root_to_node.insert(root, id);
        id
    };

    let mut terminal_nodes = BTreeMap::new();
    for comp in &graph.components {
        for pin in comp.declared_pins() {
            let tref = TerminalRef::new(&comp.id, pin);
            let group = resolve_group(&tref);
            let node = alloc_group_node(&group);
            terminal_nodes.insert(tref.key(), node);

            if !matches!(comp.kind, ComponentKind::Ground)
                && connected_pin_counts.get(&tref.key()).copied().unwrap_or(0) == 0
            {
                diagnostics.push(Diagnostic {
                    code: DiagnosticCode::DisconnectedComponent,
                    severity: DiagnosticSeverity::Warning,
                    message: format!("Pin '{}:{}' has no connected wire.", comp.id, pin),
                    component_id: Some(comp.id.clone()),
                    node_id: Some(node),
                });
            }
        }
    }

    for w in &graph.wires {
        for tref in [&w.from, &w.to] {
            let group = resolve_group(tref);
            let node = alloc_group_node(&group);
            terminal_nodes.insert(tref.key(), node);
        }
    }

    // Build compiled elements and internal nodes
    let mut elements = Vec::new();
    let mut num_vsrc = 0usize;
    let mut ideal_voltage_edges: Vec<(usize, usize, f64, String)> = Vec::new();
    let mut active_adj: HashMap<usize, Vec<usize>> = HashMap::new();
    let mut used_nodes: BTreeSet<usize> = BTreeSet::new();

    fn record_active_edge(
        used_nodes: &mut BTreeSet<usize>,
        active_adj: &mut HashMap<usize, Vec<usize>>,
        u: usize,
        v: usize,
    ) {
        used_nodes.insert(u);
        used_nodes.insert(v);
        active_adj.entry(u).or_default().push(v);
        active_adj.entry(v).or_default().push(u);
    }

    for comp in &graph.components {
        match &comp.kind {
            ComponentKind::Ground | ComponentKind::Breadboard { .. } => {}
            ComponentKind::Resistor { resistance_ohms } => {
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                if *resistance_ohms <= 0.0 || !resistance_ohms.is_finite() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Resistor '{}' has invalid resistance {} Ω.",
                            comp.id, resistance_ohms
                        ),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                record_active_edge(&mut used_nodes, &mut active_adj, a, b);
                elements.push(CompiledElement::Resistor {
                    component_id: comp.id.clone(),
                    a,
                    b,
                    resistance_ohms: *resistance_ohms,
                });
            }
            ComponentKind::Potentiometer {
                total_resistance_ohms,
                wiper_position,
                end_resistance_ohms,
            } => {
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let wiper = terminal_nodes[&format!("{}:wiper", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                let alpha = wiper_position.clamp(0.0, 1.0);
                let r_end = end_resistance_ohms.max(1e-6);
                let r_total = total_resistance_ohms.max(2.0 * r_end);
                let r_aw = (alpha * r_total).max(r_end);
                let r_wb = ((1.0 - alpha) * r_total).max(r_end);
                record_active_edge(&mut used_nodes, &mut active_adj, a, wiper);
                record_active_edge(&mut used_nodes, &mut active_adj, wiper, b);
                elements.push(CompiledElement::Potentiometer {
                    component_id: comp.id.clone(),
                    a,
                    wiper,
                    b,
                    r_aw,
                    r_wb,
                });
            }
            ComponentKind::VoltageSource {
                voltage_v,
                internal_resistance_ohms,
            } => {
                let pos = terminal_nodes[&format!("{}:pos", comp.id)];
                let neg = terminal_nodes[&format!("{}:neg", comp.id)];
                if let Some(r_int) = internal_resistance_ohms {
                    let internal_node = next_node;
                    next_node += 1;
                    let vsrc_idx = num_vsrc;
                    num_vsrc += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, neg, internal_node);
                    record_active_edge(&mut used_nodes, &mut active_adj, internal_node, pos);
                    ideal_voltage_edges.push((
                        internal_node,
                        neg,
                        *voltage_v,
                        comp.id.clone(),
                    ));
                    elements.push(CompiledElement::PracticalVoltageSource {
                        component_id: comp.id.clone(),
                        pos,
                        neg,
                        internal_node,
                        voltage_v: *voltage_v,
                        internal_resistance_ohms: r_int.max(1e-9),
                        vsrc_idx,
                    });
                } else {
                    if pos == neg {
                        if voltage_v.abs() > 1e-12 {
                            has_fatal_errors = true;
                            diagnostics.push(Diagnostic {
                                code: DiagnosticCode::DirectShortCircuit,
                                severity: DiagnosticSeverity::Error,
                                message: format!(
                                    "Direct short circuit across ideal voltage source '{}' ({} V).",
                                    comp.id, voltage_v
                                ),
                                component_id: Some(comp.id.clone()),
                                node_id: Some(pos),
                            });
                        } else {
                            has_fatal_errors = true;
                            diagnostics.push(Diagnostic {
                                code: DiagnosticCode::InconsistentVoltageConstraint,
                                severity: DiagnosticSeverity::Error,
                                message: format!(
                                    "Shorted 0V ideal voltage source '{}' creates an underdetermined current loop.",
                                    comp.id
                                ),
                                component_id: Some(comp.id.clone()),
                                node_id: Some(pos),
                            });
                        }
                    } else {
                        ideal_voltage_edges.push((pos, neg, *voltage_v, comp.id.clone()));
                    }
                    let vsrc_idx = num_vsrc;
                    num_vsrc += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, pos, neg);
                    elements.push(CompiledElement::IdealVoltageSource {
                        component_id: comp.id.clone(),
                        pos,
                        neg,
                        voltage_v: *voltage_v,
                        vsrc_idx,
                    });
                }
            }
            ComponentKind::AcVoltageSource {
                v_rms,
                freq_hz,
                phase_deg,
                dc_offset_v,
                internal_resistance_ohms,
            } => {
                let pos = terminal_nodes[&format!("{}:pos", comp.id)];
                let neg = terminal_nodes[&format!("{}:neg", comp.id)];
                let vsrc_idx = num_vsrc;
                num_vsrc += 1;
                if let Some(r_int) = internal_resistance_ohms {
                    let internal_node = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, neg, internal_node);
                    record_active_edge(&mut used_nodes, &mut active_adj, internal_node, pos);
                    ideal_voltage_edges.push((
                        internal_node,
                        neg,
                        *v_rms + *dc_offset_v,
                        comp.id.clone(),
                    ));
                    elements.push(CompiledElement::AcVoltageSource {
                        component_id: comp.id.clone(),
                        pos,
                        neg,
                        internal_node: Some(internal_node),
                        v_rms: *v_rms,
                        freq_hz: *freq_hz,
                        phase_deg: *phase_deg,
                        dc_offset_v: *dc_offset_v,
                        internal_resistance_ohms: Some(r_int.max(1e-9)),
                        vsrc_idx,
                    });
                } else {
                    if pos == neg {
                        if v_rms.abs() > 1e-12 || dc_offset_v.abs() > 1e-12 {
                            has_fatal_errors = true;
                            diagnostics.push(Diagnostic {
                                code: DiagnosticCode::DirectShortCircuit,
                                severity: DiagnosticSeverity::Error,
                                message: format!(
                                    "Direct short circuit across AC voltage source '{}' ({} Vrms).",
                                    comp.id, v_rms
                                ),
                                component_id: Some(comp.id.clone()),
                                node_id: Some(pos),
                            });
                        } else {
                            has_fatal_errors = true;
                            diagnostics.push(Diagnostic {
                                code: DiagnosticCode::InconsistentVoltageConstraint,
                                severity: DiagnosticSeverity::Error,
                                message: format!(
                                    "Shorted 0V AC voltage source '{}' creates an underdetermined loop.",
                                    comp.id
                                ),
                                component_id: Some(comp.id.clone()),
                                node_id: Some(pos),
                            });
                        }
                    } else {
                        ideal_voltage_edges.push((
                            pos,
                            neg,
                            *v_rms + *dc_offset_v,
                            comp.id.clone(),
                        ));
                    }
                    record_active_edge(&mut used_nodes, &mut active_adj, pos, neg);
                    elements.push(CompiledElement::AcVoltageSource {
                        component_id: comp.id.clone(),
                        pos,
                        neg,
                        internal_node: None,
                        v_rms: *v_rms,
                        freq_hz: *freq_hz,
                        phase_deg: *phase_deg,
                        dc_offset_v: *dc_offset_v,
                        internal_resistance_ohms: None,
                        vsrc_idx,
                    });
                }
            }
            ComponentKind::CurrentSource { current_a } => {
                let pos = terminal_nodes[&format!("{}:pos", comp.id)];
                let neg = terminal_nodes[&format!("{}:neg", comp.id)];
                record_active_edge(&mut used_nodes, &mut active_adj, pos, neg);
                elements.push(CompiledElement::CurrentSource {
                    component_id: comp.id.clone(),
                    pos,
                    neg,
                    current_a: *current_a,
                });
            }
            ComponentKind::Capacitor {
                capacitance_f,
                initial_voltage_v,
            } => {
                let pos = terminal_nodes[&format!("{}:pos", comp.id)];
                let neg = terminal_nodes[&format!("{}:neg", comp.id)];
                used_nodes.insert(pos);
                used_nodes.insert(neg);
                match mode {
                    CompilationMode::Dc => {
                        // In DC operating point, capacitor is an open circuit.
                    }
                    CompilationMode::TransientInitClamp => {
                        if pos == neg {
                            if initial_voltage_v.abs() > 1e-12 {
                                has_fatal_errors = true;
                                diagnostics.push(Diagnostic {
                                    code: DiagnosticCode::DirectShortCircuit,
                                    severity: DiagnosticSeverity::Error,
                                    message: format!(
                                        "Shorted capacitor '{}' has non-zero initial voltage {} V.",
                                        comp.id, initial_voltage_v
                                    ),
                                    component_id: Some(comp.id.clone()),
                                    node_id: Some(pos),
                                });
                            }
                        } else {
                            ideal_voltage_edges.push((
                                pos,
                                neg,
                                *initial_voltage_v,
                                format!("{}@t=0", comp.id),
                            ));
                        }
                        let vsrc_idx = num_vsrc;
                        num_vsrc += 1;
                        record_active_edge(&mut used_nodes, &mut active_adj, pos, neg);
                        elements.push(CompiledElement::IdealVoltageSource {
                            component_id: comp.id.clone(),
                            pos,
                            neg,
                            voltage_v: *initial_voltage_v,
                            vsrc_idx,
                        });
                    }
                    CompilationMode::TransientStep => {
                        record_active_edge(&mut used_nodes, &mut active_adj, pos, neg);
                        elements.push(CompiledElement::Capacitor {
                            component_id: comp.id.clone(),
                            pos,
                            neg,
                            capacitance_f: *capacitance_f,
                            initial_voltage_v: *initial_voltage_v,
                        });
                    }
                }
            }
            ComponentKind::Inductor {
                inductance_h,
                series_resistance_ohms,
                initial_current_a,
            } => {
                if *inductance_h <= 0.0 || !inductance_h.is_finite() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Inductor '{}' has invalid inductance {} H.",
                            comp.id, inductance_h
                        ),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                match mode {
                    CompilationMode::Dc => {
                        record_active_edge(&mut used_nodes, &mut active_adj, a, b);
                        elements.push(CompiledElement::Resistor {
                            component_id: comp.id.clone(),
                            a,
                            b,
                            resistance_ohms: series_resistance_ohms.max(1e-3),
                        });
                    }
                    CompilationMode::TransientInitClamp => {
                        // Stamp optional series resistor + open/initial-current source + 1G conditioning
                        let l_pos = if *series_resistance_ohms > 0.0 {
                            let n = next_node;
                            next_node += 1;
                            record_active_edge(&mut used_nodes, &mut active_adj, a, n);
                            elements.push(CompiledElement::Resistor {
                                component_id: format!("{}::__rs", comp.id),
                                a,
                                b: n,
                                resistance_ohms: *series_resistance_ohms,
                            });
                            n
                        } else {
                            a
                        };
                        record_active_edge(&mut used_nodes, &mut active_adj, l_pos, b);
                        elements.push(CompiledElement::Resistor {
                            component_id: format!("{}::__l_init_bleed", comp.id),
                            a: l_pos,
                            b,
                            resistance_ohms: 1.0e9,
                        });
                        if initial_current_a.abs() > 0.0 {
                            elements.push(CompiledElement::CurrentSource {
                                component_id: comp.id.clone(),
                                pos: b,
                                neg: l_pos,
                                current_a: *initial_current_a,
                            });
                        }
                    }
                    CompilationMode::TransientStep => {
                        let int_node = if *series_resistance_ohms > 0.0 {
                            let n = next_node;
                            next_node += 1;
                            record_active_edge(&mut used_nodes, &mut active_adj, a, n);
                            n
                        } else {
                            a
                        };
                        record_active_edge(&mut used_nodes, &mut active_adj, int_node, b);
                        elements.push(CompiledElement::Inductor {
                            component_id: comp.id.clone(),
                            a,
                            b,
                            int_node,
                            inductance_h: *inductance_h,
                            series_resistance_ohms: *series_resistance_ohms,
                            initial_current_a: *initial_current_a,
                        });
                    }
                }
            }
            ComponentKind::Fuse {
                rating_a,
                i2t_melt_a2s,
                r_cold_ohms,
                blown,
            } => {
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                record_active_edge(&mut used_nodes, &mut active_adj, a, b);
                elements.push(CompiledElement::Fuse {
                    component_id: comp.id.clone(),
                    a,
                    b,
                    rating_a: rating_a.max(1e-3),
                    i2t_melt_a2s: i2t_melt_a2s.max(0.0),
                    r_cold_ohms: r_cold_ohms.max(1e-3),
                    blown: *blown,
                });
            }
            ComponentKind::DpstSwitch { closed, r_on_ohms } => {
                let a1 = terminal_nodes[&format!("{}:a1", comp.id)];
                let b1 = terminal_nodes[&format!("{}:b1", comp.id)];
                let a2 = terminal_nodes[&format!("{}:a2", comp.id)];
                let b2 = terminal_nodes[&format!("{}:b2", comp.id)];
                record_active_edge(&mut used_nodes, &mut active_adj, a1, b1);
                record_active_edge(&mut used_nodes, &mut active_adj, a2, b2);
                elements.push(CompiledElement::DpstSwitch {
                    component_id: comp.id.clone(),
                    a1,
                    b1,
                    a2,
                    b2,
                    closed: *closed,
                    r_on_ohms: r_on_ohms.max(1e-6),
                });
            }
            ComponentKind::Transformer {
                turns_ratio,
                r_pri_ohms,
                r_sec_ohms,
                r_mag_ohms,
                isolation_bleed_ohms,
            } => {
                let p1 = terminal_nodes[&format!("{}:p1", comp.id)];
                let p2 = terminal_nodes[&format!("{}:p2", comp.id)];
                let s1 = terminal_nodes[&format!("{}:s1", comp.id)];
                let s2 = terminal_nodes[&format!("{}:s2", comp.id)];
                let vsrc_idx = num_vsrc;
                num_vsrc += 1;
                record_active_edge(&mut used_nodes, &mut active_adj, p1, p2);
                record_active_edge(&mut used_nodes, &mut active_adj, s1, s2);
                record_active_edge(&mut used_nodes, &mut active_adj, p2, 0);
                record_active_edge(&mut used_nodes, &mut active_adj, s2, 0);
                elements.push(CompiledElement::Transformer {
                    component_id: comp.id.clone(),
                    p1,
                    p2,
                    s1,
                    s2,
                    turns_ratio: *turns_ratio,
                    r_pri_ohms: r_pri_ohms.max(0.0),
                    r_sec_ohms: r_sec_ohms.max(1e-4),
                    r_mag_ohms: r_mag_ohms.max(1.0),
                    isolation_bleed_ohms: isolation_bleed_ohms.max(1.0),
                    vsrc_idx,
                });
            }
            ComponentKind::CurrentTransformer {
                turns_ratio,
                r_pri_ohms,
                r_sec_ohms,
                r_clamp_open_ohms,
                polarity_sign,
                cancelled,
                isolation_bleed_ohms,
            } => {
                let p1 = terminal_nodes[&format!("{}:p1", comp.id)];
                let p2 = terminal_nodes[&format!("{}:p2", comp.id)];
                let s1 = terminal_nodes[&format!("{}:s1", comp.id)];
                let s2 = terminal_nodes[&format!("{}:s2", comp.id)];
                let sec_int = next_node;
                next_node += 1;
                record_active_edge(&mut used_nodes, &mut active_adj, p1, p2);
                record_active_edge(&mut used_nodes, &mut active_adj, s1, sec_int);
                record_active_edge(&mut used_nodes, &mut active_adj, sec_int, s2);
                record_active_edge(&mut used_nodes, &mut active_adj, s2, 0);
                elements.push(CompiledElement::CurrentTransformer {
                    component_id: comp.id.clone(),
                    p1,
                    p2,
                    s1,
                    s2,
                    sec_int,
                    turns_ratio: turns_ratio.max(1.0),
                    r_pri_ohms: r_pri_ohms.max(1e-5),
                    r_sec_ohms: r_sec_ohms.max(1e-3),
                    r_clamp_open_ohms: r_clamp_open_ohms.max(10.0),
                    polarity_sign: if *polarity_sign < 0.0 { -1.0 } else { 1.0 },
                    cancelled: *cancelled,
                    isolation_bleed_ohms: isolation_bleed_ohms.max(1.0),
                });
            }
            ComponentKind::BuckRegulator {
                v_out_v,
                v_in_min_v,
                v_in_max_v,
                efficiency,
                r_out_ohms,
                quiescent_a,
                destroyed,
            } => {
                let vin = terminal_nodes[&format!("{}:vin", comp.id)];
                let gnd = terminal_nodes[&format!("{}:gnd", comp.id)];
                let vout = terminal_nodes[&format!("{}:vout", comp.id)];
                let vsrc_idx = num_vsrc;
                num_vsrc += 1;
                record_active_edge(&mut used_nodes, &mut active_adj, vin, gnd);
                record_active_edge(&mut used_nodes, &mut active_adj, vout, gnd);
                elements.push(CompiledElement::BuckRegulator {
                    component_id: comp.id.clone(),
                    vin,
                    gnd,
                    vout,
                    v_out_v: *v_out_v,
                    v_in_min_v: *v_in_min_v,
                    v_in_max_v: *v_in_max_v,
                    efficiency: efficiency.clamp(0.1, 0.99),
                    r_out_ohms: r_out_ohms.max(1e-3),
                    quiescent_a: quiescent_a.max(0.0),
                    destroyed: *destroyed,
                    vsrc_idx,
                });
            }
            ComponentKind::SpstSwitch { closed, r_on_ohms } => {
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                used_nodes.insert(a);
                used_nodes.insert(b);
                if *closed {
                    record_active_edge(&mut used_nodes, &mut active_adj, a, b);
                } else {
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::OpenBranch,
                        severity: DiagnosticSeverity::Info,
                        message: format!("Switch '{}' is open (non-conducting).", comp.id),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                elements.push(CompiledElement::Switch {
                    component_id: comp.id.clone(),
                    a,
                    b,
                    closed: *closed,
                    r_on_ohms: r_on_ohms.max(1e-6),
                    is_push_button: false,
                });
            }
            ComponentKind::PushButton {
                pressed: closed,
                r_on_ohms,
            } => {
                let a = terminal_nodes[&format!("{}:a", comp.id)];
                let b = terminal_nodes[&format!("{}:b", comp.id)];
                used_nodes.insert(a);
                used_nodes.insert(b);
                if *closed {
                    record_active_edge(&mut used_nodes, &mut active_adj, a, b);
                } else {
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::OpenBranch,
                        severity: DiagnosticSeverity::Info,
                        message: format!("PushButton '{}' is open (non-conducting).", comp.id),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                elements.push(CompiledElement::Switch {
                    component_id: comp.id.clone(),
                    a,
                    b,
                    closed: *closed,
                    r_on_ohms: r_on_ohms.max(1e-6),
                    is_push_button: true,
                });
            }
            ComponentKind::Diode { params }
            | ComponentKind::Led { params }
            | ComponentKind::ZenerDiode { params }
            | ComponentKind::TvsDiode { params } => {
                let device_kind = match &comp.kind {
                    ComponentKind::Led { .. } => DiodeDeviceKind::Led,
                    ComponentKind::ZenerDiode { .. } => DiodeDeviceKind::Zener,
                    ComponentKind::TvsDiode { .. } => DiodeDeviceKind::Tvs,
                    _ => DiodeDeviceKind::Standard,
                };
                if let Err(err_msg) = params.validate() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!("Component '{}': {err_msg}", comp.id),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                let anode = terminal_nodes[&format!("{}:anode", comp.id)];
                let cathode = terminal_nodes[&format!("{}:cathode", comp.id)];
                let internal_node = next_node;
                next_node += 1;
                record_active_edge(&mut used_nodes, &mut active_adj, anode, internal_node);
                record_active_edge(&mut used_nodes, &mut active_adj, internal_node, cathode);
                elements.push(CompiledElement::Diode {
                    component_id: comp.id.clone(),
                    anode,
                    cathode,
                    internal_node,
                    params: *params,
                    device_kind,
                });
            }
            ComponentKind::Bjt { params } => {
                if let Err(err_msg) = params.validate() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!("Component '{}': {err_msg}", comp.id),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                let c = terminal_nodes[&format!("{}:collector", comp.id)];
                let b = terminal_nodes[&format!("{}:base", comp.id)];
                let e = terminal_nodes[&format!("{}:emitter", comp.id)];

                let c_int = if params.rc_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, c, n);
                    n
                } else {
                    c
                };
                let b_int = if params.rb_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, b, n);
                    n
                } else {
                    b
                };
                let e_int = if params.re_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, e, n);
                    n
                } else {
                    e
                };

                record_active_edge(&mut used_nodes, &mut active_adj, c_int, b_int);
                record_active_edge(&mut used_nodes, &mut active_adj, b_int, e_int);
                record_active_edge(&mut used_nodes, &mut active_adj, c_int, e_int);

                elements.push(CompiledElement::Bjt {
                    component_id: comp.id.clone(),
                    c,
                    b,
                    e,
                    c_int,
                    b_int,
                    e_int,
                    params: *params,
                });
            }
            ComponentKind::Mosfet { params } => {
                if let Err(err_msg) = params.validate() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!("Component '{}': {err_msg}", comp.id),
                        component_id: Some(comp.id.clone()),
                        node_id: None,
                    });
                }
                let g = terminal_nodes[&format!("{}:gate", comp.id)];
                let d = terminal_nodes[&format!("{}:drain", comp.id)];
                let s = terminal_nodes[&format!("{}:source", comp.id)];
                let body = if params.body_tied_to_source {
                    s
                } else {
                    terminal_nodes[&format!("{}:body", comp.id)]
                };

                let d_int = if params.rd_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, d, n);
                    n
                } else {
                    d
                };
                let s_int = if params.rs_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    record_active_edge(&mut used_nodes, &mut active_adj, s, n);
                    n
                } else {
                    s
                };
                let bd_int = if params.body_diode.rs_ohms > 0.0 {
                    let n = next_node;
                    next_node += 1;
                    used_nodes.insert(n);
                    n
                } else {
                    // Fallback unused node sentinel; only stamped when body_diode.rs_ohms > 0
                    match params.polarity {
                        crate::mosfet::MosfetPolarity::Nmos => body,
                        crate::mosfet::MosfetPolarity::Pmos => d_int,
                    }
                };

                used_nodes.insert(g);
                record_active_edge(&mut used_nodes, &mut active_adj, d_int, s_int);
                record_active_edge(&mut used_nodes, &mut active_adj, body, d_int);
                record_active_edge(&mut used_nodes, &mut active_adj, body, s_int);
                if params.body_diode.rs_ohms > 0.0 {
                    record_active_edge(&mut used_nodes, &mut active_adj, body, bd_int);
                    record_active_edge(&mut used_nodes, &mut active_adj, bd_int, d_int);
                }
                if params.g_gate_leak_s > 1e-9 {
                    record_active_edge(&mut used_nodes, &mut active_adj, g, body);
                }

                elements.push(CompiledElement::Mosfet {
                    component_id: comp.id.clone(),
                    g,
                    d,
                    s,
                    body,
                    d_int,
                    s_int,
                    bd_int,
                    params: *params,
                });
            }
        }
    }

    for w in &graph.wires {
        let from = terminal_nodes[&w.from.key()];
        let to = terminal_nodes[&w.to.key()];
        match w.kind {
            WireKind::Ideal => {}
            WireKind::Resistive { resistance_ohms } => {
                if resistance_ohms <= 0.0 || !resistance_ohms.is_finite() {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Resistive wire '{}' has invalid resistance {} Ω.",
                            w.id, resistance_ohms
                        ),
                        component_id: None,
                        node_id: None,
                    });
                }
                record_active_edge(&mut used_nodes, &mut active_adj, from, to);
                elements.push(CompiledElement::ResistiveWire {
                    wire_id: w.id.clone(),
                    from,
                    to,
                    resistance_ohms,
                });
            }
            WireKind::CurrentProbe => {
                if from == to {
                    has_fatal_errors = true;
                    diagnostics.push(Diagnostic {
                        code: DiagnosticCode::InconsistentVoltageConstraint,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "CurrentProbe wire '{}' connects a single equipotential node (underdetermined ideal loop).",
                            w.id
                        ),
                        component_id: None,
                        node_id: Some(from),
                    });
                } else {
                    ideal_voltage_edges.push((from, to, 0.0, format!("probe:{}", w.id)));
                }
                let vsrc_idx = num_vsrc;
                num_vsrc += 1;
                record_active_edge(&mut used_nodes, &mut active_adj, from, to);
                elements.push(CompiledElement::CurrentProbeWire {
                    wire_id: w.id.clone(),
                    from,
                    to,
                    vsrc_idx,
                });
            }
        }
    }

    // Check ideal voltage loops (both conflicting voltages and redundant 0V ideal loops).
    check_ideal_voltage_loops(
        &ideal_voltage_edges,
        &mut diagnostics,
        &mut has_fatal_errors,
    );

    // Check for floating nodes with no DC/active path to Ground (node 0).
    if ground_root.is_some() {
        let mut reachable: BTreeSet<usize> = BTreeSet::new();
        let mut queue = VecDeque::new();
        reachable.insert(0);
        queue.push_back(0);
        while let Some(u) = queue.pop_front() {
            if let Some(nbrs) = active_adj.get(&u) {
                for &v in nbrs {
                    if reachable.insert(v) {
                        queue.push_back(v);
                    }
                }
            }
        }

        for &n in &used_nodes {
            if n != 0 && !reachable.contains(&n) {
                has_fatal_errors = true;
                diagnostics.push(Diagnostic {
                    code: DiagnosticCode::FloatingNode,
                    severity: DiagnosticSeverity::Error,
                    message: format!(
                        "Electrical node {n} has no conducting path to Ground."
                    ),
                    component_id: None,
                    node_id: Some(n),
                });
            }
        }
    }

    CompiledCircuit {
        num_nodes: next_node,
        num_vsrc,
        has_fatal_errors,
        diagnostics,
        terminal_nodes,
        elements,
        ideal_wire_ids,
    }
}

fn check_ideal_voltage_loops(
    edges: &[(usize, usize, f64, String)],
    diagnostics: &mut Vec<Diagnostic>,
    has_fatal_errors: &mut bool,
) {
    let mut adj: HashMap<usize, Vec<(usize, f64, &str)>> = HashMap::new();
    let mut nodes = BTreeSet::new();
    for (pos, neg, dv, label) in edges {
        nodes.insert(*pos);
        nodes.insert(*neg);
        // V(pos) - V(neg) = dv  => V(neg) = V(pos) - dv, V(pos) = V(neg) + dv
        adj.entry(*pos).or_default().push((*neg, -*dv, label.as_str()));
        adj.entry(*neg).or_default().push((*pos, *dv, label.as_str()));
    }

    let mut pot: HashMap<usize, f64> = HashMap::new();
    let mut parent_edge: HashMap<usize, (usize, usize)> = HashMap::new();
    // Track undirected edge indices via adjacency index to avoid flagging the tree parent edge
    let mut adj_indexed: HashMap<usize, Vec<(usize, usize, f64, &str)>> = HashMap::new();
    for (edge_idx, (pos, neg, dv, label)) in edges.iter().enumerate() {
        adj_indexed
            .entry(*pos)
            .or_default()
            .push((edge_idx, *neg, -*dv, label.as_str()));
        adj_indexed
            .entry(*neg)
            .or_default()
            .push((edge_idx, *pos, *dv, label.as_str()));
    }
    let _ = adj;

    let mut seen_edges: BTreeSet<usize> = BTreeSet::new();
    for start in nodes {
        if pot.contains_key(&start) {
            continue;
        }
        pot.insert(start, 0.0);
        let mut q = VecDeque::new();
        q.push_back(start);

        while let Some(u) = q.pop_front() {
            let pu = pot[&u];
            if let Some(nbrs) = adj_indexed.get(&u) {
                for &(edge_idx, v, delta, label) in nbrs {
                    if !seen_edges.insert(edge_idx) {
                        continue;
                    }
                    let expected_pv = pu + delta;
                    if let Some(&existing_pv) = pot.get(&v) {
                        let mismatch = (expected_pv - existing_pv).abs();
                        *has_fatal_errors = true;
                        let msg = if mismatch > 1e-9 {
                            format!(
                                "Conflicting ideal voltage constraint loop involving '{label}' (mismatch {mismatch:.6e} V)."
                            )
                        } else {
                            format!(
                                "Redundant ideal voltage loop involving '{label}' makes loop current underdetermined."
                            )
                        };
                        diagnostics.push(Diagnostic {
                            code: DiagnosticCode::InconsistentVoltageConstraint,
                            severity: DiagnosticSeverity::Error,
                            message: msg,
                            component_id: None,
                            node_id: Some(v),
                        });
                    } else {
                        pot.insert(v, expected_pv);
                        parent_edge.insert(v, (u, edge_idx));
                        q.push_back(v);
                    }
                }
            }
        }
    }
}
