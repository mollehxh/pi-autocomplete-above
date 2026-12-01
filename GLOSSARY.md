# Pi Autocomplete Above

The existing Pi autocomplete menu is shown above the prompt without shifting the conversation.

## Language

**Prompt**:
The editable area where the user composes input to Pi.
_Avoid_: Prompt template, system prompt

**Autocomplete menu**:
Pi's existing list of suggestions for the user's current input, including command and path completions.
_Avoid_: AI suggestions, next-step suggestions

**Transcript**:
The conversation displayed outside the **Prompt**, including messages and tool output.
_Avoid_: Session log

**Autocomplete overlay**:
The **Autocomplete menu** displayed above the **Prompt**, temporarily covering part of the **Transcript** without changing its layout.

**Native fallback**:
The editor's unmodified autocomplete behavior when the extension cannot safely display the **Autocomplete overlay**.
