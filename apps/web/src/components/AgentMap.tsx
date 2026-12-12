import { useEffect, useMemo } from 'react';
import {
  Background,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { MAIN_AGENT_ID } from '@ai-office/shared';
import { layoutAgents } from '../live/layout.js';
import { agentLabel, formatTokens } from '../live/format.js';
import type { AgentView } from '../live/state.js';

type AgentNodeData = { agent: AgentView; selected: boolean };
type AgentNode = Node<AgentNodeData, 'agent'>;

const COLUMN = 260;
const ROW = 120;

function AgentNodeCard({ data }: NodeProps<AgentNode>) {
  const { agent, selected } = data;
  const active = agent.status === 'active';
  return (
    <div className={`agent-node${selected ? ' selected' : ''}${active ? ' active' : ''}`}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="agent-node-head">
        <span className={`status-dot${active ? ' on' : ''}`} aria-hidden />
        <span className="agent-node-name">{agentLabel(agent)}</span>
        {agent.errors > 0 && <span className="badge-error">{agent.errors}</span>}
      </div>
      {agent.role && <div className="agent-node-role">{agent.role}</div>}
      <div className="agent-node-summary">{agent.lastSummary ?? 'Sin actividad'}</div>
      <div className="agent-node-meta">
        {formatTokens(agent.tokensIn + agent.tokensOut)} tokens · {agent.steps}{' '}
        {agent.steps === 1 ? 'paso' : 'pasos'}
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { agent: AgentNodeCard };

/** Reencuadra el mapa cuando aparece o desaparece un agente. */
function FitOnChange({ count }: { count: number }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = requestAnimationFrame(
      () => void fitView({ padding: 0.2, maxZoom: 1, duration: 200 }),
    );
    return () => cancelAnimationFrame(frame);
  }, [count, fitView]);
  return null;
}

interface Props {
  agents: AgentView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function AgentMap({ agents, selectedId, onSelect }: Props) {
  const { nodes, edges } = useMemo(() => {
    const placed = layoutAgents(agents);
    const ids = new Set(agents.map((a) => a.id));
    const nodes: AgentNode[] = placed.map(({ agent, depth, row }) => ({
      id: agent.id,
      type: 'agent',
      position: { x: depth * COLUMN, y: row * ROW },
      data: { agent, selected: agent.id === selectedId },
    }));
    const edges: Edge[] = agents
      .filter((a) => a.id !== MAIN_AGENT_ID)
      .map((a) => ({ ...a, source: a.parentId ?? MAIN_AGENT_ID }))
      .filter((a) => ids.has(a.source))
      .map((a) => ({
        id: `${a.source}->${a.id}`,
        source: a.source,
        target: a.id,
        animated: a.status === 'active',
        className: a.status === 'active' ? 'edge-active' : '',
      }));
    return { nodes, edges };
  }, [agents, selectedId]);

  return (
    <div className="agent-map" aria-label="Mapa de agentes">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelect(node.id)}
        nodesDraggable={false}
        nodesConnectable={false}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        minZoom={0.3}
      >
        <Background gap={20} size={1} />
        <FitOnChange count={nodes.length} />
      </ReactFlow>
    </div>
  );
}
