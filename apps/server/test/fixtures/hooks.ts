/** Entradas de hooks con la forma documentada por Claude Code. */

const common = {
  session_id: 'ses-1',
  transcript_path: '/Users/dev/.claude/projects/x/ses-1.jsonl',
  cwd: '/Users/dev/dex-staking',
  permission_mode: 'default',
};

export const SECRET_PROMPT = 'mi clave privada es 0xDEADBEEF, despliega en mainnet';

export const hooks = {
  sessionStart: {
    ...common,
    hook_event_name: 'SessionStart',
    source: 'startup',
    model: 'claude-opus-5-5',
  },
  userPrompt: { ...common, hook_event_name: 'UserPromptSubmit', prompt: SECRET_PROMPT },
  preEdit: {
    ...common,
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: {
      file_path: '/Users/dev/dex-staking/contracts/StakingPool.sol',
      old_string: 'a\nb',
      new_string: 'a\nb\nc\nd',
    },
    tool_use_id: 'toolu_1',
  },
  postWrite: {
    ...common,
    hook_event_name: 'PostToolUse',
    tool_name: 'Write',
    tool_input: { file_path: '/Users/dev/dex-staking/README.md', content: 'uno\ndos\ntres' },
    tool_response: { filePath: '/Users/dev/dex-staking/README.md', type: 'create' },
    tool_use_id: 'toolu_2',
    duration_ms: 12,
  },
  bashFailure: {
    ...common,
    hook_event_name: 'PostToolUseFailure',
    tool_name: 'Bash',
    tool_input: { command: 'forge test --match-test claimRewards', description: 'Ejecutar tests' },
    tool_use_id: 'toolu_3',
    error: `Exit code 1\n${SECRET_PROMPT}`,
    is_interrupt: false,
    duration_ms: 4187,
  },
  subagentStart: {
    ...common,
    hook_event_name: 'SubagentStart',
    agent_id: 'agent-abc',
    agent_type: 'Explore',
  },
  subagentTool: {
    ...common,
    hook_event_name: 'PostToolUse',
    agent_id: 'agent-abc',
    agent_type: 'Explore',
    tool_name: 'Grep',
    tool_input: { pattern: 'onlyOwner', path: '/Users/dev/dex-staking/contracts' },
    tool_response: { matches: 3 },
    tool_use_id: 'toolu_4',
  },
  subagentStop: {
    ...common,
    hook_event_name: 'SubagentStop',
    stop_hook_active: false,
    agent_id: 'agent-abc',
    agent_type: 'Explore',
    last_assistant_message: SECRET_PROMPT,
  },
  taskCreated: {
    ...common,
    hook_event_name: 'TaskCreated',
    task_id: '1',
    task_subject: 'Corregir claimRewards',
  },
  taskCompleted: {
    ...common,
    hook_event_name: 'TaskCompleted',
    task_id: '1',
    task_subject: 'Corregir claimRewards',
  },
  permission: {
    ...common,
    hook_event_name: 'Notification',
    message: 'Claude needs your permission',
    notification_type: 'permission_prompt',
  },
  idle: {
    ...common,
    hook_event_name: 'Notification',
    message: 'Claude is waiting',
    notification_type: 'idle_prompt',
  },
  stop: {
    ...common,
    hook_event_name: 'Stop',
    stop_hook_active: false,
    last_assistant_message: SECRET_PROMPT,
  },
  sessionEnd: { ...common, hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' },
};

const str = (key: string, value: string) => ({ key, value: { stringValue: value } });
const int = (key: string, value: number) => ({ key, value: { intValue: String(value) } });
const dbl = (key: string, value: number) => ({ key, value: { doubleValue: value } });

/** Exportación OTLP/HTTP JSON con un `api_request` del agente principal y otro de un subagente. */
export const otlpLogs = {
  resourceLogs: [
    {
      resource: { attributes: [str('service.name', 'claude-code')] },
      scopeLogs: [
        {
          scope: { name: 'com.anthropic.claude_code.events' },
          logRecords: [
            {
              timeUnixNano: '1797083000000000000',
              body: { stringValue: 'claude_code.api_request' },
              attributes: [
                str('event.name', 'api_request'),
                str('event.timestamp', '2026-12-12T14:42:05.120Z'),
                str('session.id', 'ses-1'),
                str('model', 'claude-opus-5-5'),
                int('input_tokens', 1200),
                int('output_tokens', 340),
                int('cache_read_tokens', 18000),
                int('cache_creation_tokens', 500),
                dbl('cost_usd', 0.0425),
                int('duration_ms', 3100),
              ],
            },
            {
              body: { stringValue: 'claude_code.api_request' },
              attributes: [
                str('event.name', 'api_request'),
                str('event.timestamp', '2026-12-12T14:42:09.000Z'),
                str('session.id', 'ses-1'),
                str('agent_id', 'agent-abc'),
                str('agent.name', 'Explore'),
                str('model', 'claude-haiku-5-5'),
                int('input_tokens', 800),
                int('output_tokens', 90),
                int('cache_read_tokens', 0),
                int('cache_creation_tokens', 0),
                dbl('cost_usd', 0.0012),
                int('duration_ms', 900),
              ],
            },
            {
              body: { stringValue: 'claude_code.user_prompt' },
              attributes: [str('event.name', 'user_prompt'), str('session.id', 'ses-1')],
            },
            {
              body: { stringValue: 'claude_code.api_error' },
              attributes: [
                str('event.name', 'api_error'),
                str('session.id', 'ses-1'),
                str('model', 'claude-opus-5-5'),
                str('error', 'secreto en el mensaje de error'),
                int('status_code', 529),
              ],
            },
          ],
        },
      ],
    },
  ],
};
