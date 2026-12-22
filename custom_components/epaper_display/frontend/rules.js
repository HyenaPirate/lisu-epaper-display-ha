import { paramPicker } from "./files.js?v=3.0.1";
const el = (tag, text = "") =>
  Object.assign(document.createElement(tag), { textContent: text });
function btn(text, click, style = "") {
  const b = el("button", text);
  b.type = "button";
  b.onclick = click;
  b.className = style;
  return b;
}
function line(...items) {
  const row = el("div");
  row.className = "actions";
  row.append(...items);
  return row;
}
function select(options, value, change) {
  const s = el("select");
  for (const opt of options) s.add(new Option(String(opt), String(opt)));
  s.value = String(value);
  s.onchange = () => change(options[s.selectedIndex]);
  return s;
}
function label(name, control) {
  const l = el("label", name);
  l.append(control);
  return l;
}
function initial(d) {
  return (
    d.choices?.[0] ??
    { bool: false, int: 0, float: 0, NoneType: null, dict: {}, list: [] }[
      d.type
    ] ??
    ""
  );
}
function input(d, value, change) {
  const choices = d.choices || (d.type === "bool" ? [true, false] : null);
  if (choices) return select(choices, value, change);
  const json = ["dict", "list", "Any", "_empty"].includes(d.type);
  const f = el(json ? "textarea" : "input");
  if (["int", "float"].includes(d.type)) {
    f.type = "number";
    f.required = true;
    f.step = d.type === "int" ? "1" : "any";
  }
  f.value = json ? JSON.stringify(value) : (value ?? "");
  f.oninput = () => {
    try {
      const v = json
        ? JSON.parse(f.value)
        : f.type === "number"
          ? f.valueAsNumber
          : f.value;
      f.setCustomValidity("");
      change(v);
    } catch {
      f.setCustomValidity("Use valid JSON");
    }
  };
  return f;
}
export function rulesPane(panel) {
  const page = panel.$("rulesPane"),
    m = panel.menu;
  const refresh = () => rulesPane(panel);
  const edit = (original = null) => {
    panel.original = original;
    panel.rule = original
      ? JSON.parse(JSON.stringify(original))
      : { name: "", enabled: true, triggers: [], conditions: [], actions: [] };
    refresh();
  };
  const write = (original, replacement, question) => {
    if (!confirm(question)) return;
    panel.task(async () => {
      m.rules = await panel.request("rule", { original, replacement });
      panel.rule = null;
      panel.status("Rules saved on Pi");
      refresh();
    });
  };
  const box = el("section");
  page.replaceChildren(box);
  const r = panel.rule;
  if (!r) {
    box.append(
      line(
        el("h2", "Pi rules"),
        btn("+ New rule", () => edit(), "primary"),
      ),
    );
    if (!m.rules.length) box.append(el("small", "No rules configured."));
    for (const rule of m.rules) {
      const details = el("details"),
        summary = el(
          "summary",
          rule.name + " · " + (rule.enabled ? "Enabled" : "Disabled"),
        );
      details.append(summary, el("pre", JSON.stringify(rule, null, 2)));
      const toggle = rule.enabled ? "Disable" : "Enable";
      box.append(
        line(
          details,
          btn("Edit", () => edit(rule)),

          btn("Duplicate", () => {
            const copy = JSON.parse(JSON.stringify(rule));
            const base = rule.name + " - Copy";

            copy.name = base;
            copy.enabled = false;

            let n = 2;

            while (m.rules.some((r) => r.name === copy.name)) {
              copy.name = base + " " + n++;
            }

            write(null, copy, "Create disabled rule " + copy.name + "?");
          }),

          btn(toggle, () =>
            write(
              rule,
              { ...rule, enabled: !rule.enabled },
              toggle + " " + rule.name + "?",
            ),
          ),

          btn(
            "Delete",
            () => write(rule, null, "Delete " + rule.name + " from the Pi?"),
            "danger",
          ),
        ),
      );
    }
    return;
  }
  const form = el("form"),
    name = el("input");
  name.required = true;
  name.value = r.name;
  name.oninput = () => (r.name = name.value);
  form.append(
    line(
      label("Rule name", name),
      label(
        "Enabled",
        select([true, false], r.enabled, (v) => (r.enabled = v)),
      ),
    ),
  );
  const spec = [
    ["triggers", "flag", "Triggers · any match", m.flags],
    ["conditions", "state", "Conditions · all must match", m.states],
    ["actions", "name", "Actions", m.actions],
  ];
  for (const [key, field, title, defs] of spec) {
    const items = r[key],
      names = defs.map((d) => d.name);
    function make(d) {
      if (field === "flag") return { flag: d.name };
      if (field === "state")
        return { state: d.name, operator: "==", value: initial(d) };
      const args = {};
      for (const p of d.parameters) if (p.required) args[p.name] = initial(p);
      return { name: d.name, args };
    }
    form.append(
      el("hr"),
      line(
        el("h3", title),
        btn("+ Add", () => {
          items.push(make(defs[0]));
          refresh();
        }),
      ),
    );
    items.forEach((item, index) => {
      const d = defs.find((v) => v.name === item[field]);
      const row = el("div");
      row.className = "ruleRow";
      const move = (step) => {
        items.splice(index, 1);
        items.splice(index + step, 0, item);
        refresh();
      };
      const bar = line(
        select(names, item[field], (v) => {
          items[index] = make(defs.find((x) => x.name === v));
          refresh();
        }),
      );
      if (index) bar.append(btn("↑", () => move(-1)));
      if (index + 1 < items.length) bar.append(btn("↓", () => move(1)));
      bar.append(
        btn("Remove", () => {
          items.splice(index, 1);
          refresh();
        }),
      );
      row.append(bar, el("small", d?.description || ""));
      if (d && field === "flag" && d.type !== "NoneType") {
        const any = !("value" in item);
        row.append(
          line(
            select(
              ["Any value", "Equals"],
              any ? "Any value" : "Equals",
              (v) => {
                if (v === "Any value") delete item.value;
                else item.value = initial(d);
                refresh();
              },
            ),
            ...(any ? [] : [input(d, item.value, (v) => (item.value = v))]),
          ),
        );
      }
      if (d && field === "state") {
        const ops = ["int", "float", "str"].includes(d.type)
          ? m.operators
          : ["==", "!="];
        row.append(
          line(
            select(ops, item.operator, (v) => (item.operator = v)),
            input(d, item.value, (v) => (item.value = v)),
          ),
        );
      }
      if (d && field === "name") {
        for (const p of d.parameters) {
          const present = p.name in item.args;
          const control = line();
          if (!p.required)
            control.append(
              select(
                ["Default", "Custom"],
                present ? "Custom" : "Default",
                (v) => {
                  if (v === "Default") delete item.args[p.name];
                  else item.args[p.name] = p.default ?? initial(p);
                  refresh();
                },
              ),
            );
          if (present) {
            const f = input(
              p,
              item.args[p.name],
              (v) => (item.args[p.name] = v),
            );
            control.append(f);
            paramPicker(panel, control, item.name, p, f);
          } else
            control.append(
              el("small", p.default == null ? "Pi default" : String(p.default)),
            );
          row.append(label(p.name + " · " + p.type, control));
        }
      }
      form.append(row);
    });
  }
  const preview = el("pre"),
    save = el("button", "Save rule");
  save.className = "primary";
  save.type = "submit";
  form.append(
    el("hr"),
    line(
      save,
      btn("Preview JSON", () => {
        preview.textContent = JSON.stringify(r, null, 2);
      }),
      btn("Discard", () => {
        if (confirm("Discard rule draft?")) {
          panel.rule = null;
          refresh();
        }
      }),
    ),
    preview,
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!r.actions.length || !r.triggers.length) {
      panel.status("Add a trigger and an action.", true);
      return;
    }
    write(panel.original, r, "Save " + r.name + " on the Pi?");
  };
  box.append(form);
}
