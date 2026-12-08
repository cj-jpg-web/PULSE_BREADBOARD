import React, { useMemo, useState } from 'react';
import { GripVertical, Plus, Search } from 'lucide-react';
import type { ComponentDefinition } from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';

interface ComponentPaletteProps {
  registry: ComponentRegistry;
  onAddComponent: (definitionId: string) => void;
  onActivateWireTool: () => void;
}

export const ComponentPalette: React.FC<ComponentPaletteProps> = ({
  registry,
  onAddComponent,
  onActivateWireTool,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');

  const categories = useMemo(
    () => ['All', ...registry.listCategories()],
    [registry]
  );

  const items = useMemo(
    () => registry.search(query, category),
    [registry, query, category]
  );

  const handleClick = (def: ComponentDefinition) => {
    if (def.electrical.primitiveKind === 'wire_tool') {
      onActivateWireTool();
      return;
    }
    onAddComponent(def.id);
  };

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50/70">
      <div className="border-b border-slate-200 bg-white p-3">
        <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-700">
          Component Library
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search components..."
            aria-label="Search components"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-2 flex flex-wrap gap-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                category === cat
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat === 'Breadboards & Wiring'
                ? 'Boards'
                : cat === 'Passive Components'
                  ? 'Passives'
                  : cat === 'Switches & Controls'
                    ? 'Switches'
                    : cat === 'Power Sources'
                      ? 'Power'
                      : cat}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {items.map((def) => {
          const isWireTool = def.electrical.primitiveKind === 'wire_tool';
          return (
            <div
              key={def.id}
              data-palette-id={def.id}
              draggable={!isWireTool}
              onDragStart={(e) => {
                if (isWireTool) return;
                e.dataTransfer.setData('application/x-pulse-component', def.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => handleClick(def)}
              className="group flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 shadow-2xs transition hover:border-sky-400 hover:bg-sky-50/40"
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-slate-900">
                  {def.identity.productName}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                  <span className="truncate font-mono">{def.identity.modelNumber ?? def.id}</span>
                  <span>•</span>
                  <span className="rounded bg-slate-100 px-1 py-0.2 font-mono text-[9.5px] text-slate-600">
                    {def.electrical.fidelityClass.replace('_', ' ')}
                  </span>
                </div>
              </div>

              <span className="shrink-0 text-slate-400 group-hover:text-sky-600">
                {isWireTool ? (
                  <Plus className="h-3.5 w-3.5" />
                ) : (
                  <GripVertical className="h-3.5 w-3.5" />
                )}
              </span>
            </div>
          );
        })}

        {items.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
            No matching components found.
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 bg-white px-3 py-2 text-[10.5px] text-slate-500">
        Drag onto canvas or click to place on the 2.54 mm grid.
      </div>
    </aside>
  );
};
