# Deck Kanban Plugin Developer Guide

Deck Kanban automatically loads Python modules from:

```
~/.local/share/deck-kanban/plugins/*.py
```

## Plugin Contract

Each plugin module must expose a `create_plugin(app)` factory returning a subclass of `deck_kanban.plugins.base.DeckPlugin`.

### Supported Lifecycle Hooks

| Hook | Arguments | Purpose |
| :--- | :--- | :--- |
| `on_load` | `()` | Allocate resources when plugin activates |
| `on_unload` | `()` | Release timers or signals on deactivate |
| `on_toolbar_build` | `header` | Append custom widgets to `Gtk.HeaderBar` |
| `on_stack_render` | `stack, card_count, header_widget` | Annotate Kanban column headers (e.g. WIP limits) |
| `on_card_render` | `card, container` | Render custom labels or metadata inside card rows |
| `on_card_detail_open` | `markdown` | Transform raw Markdown into safe Pango markup |
| `on_card_moved` | `board_id, card_id, source_stack_id, target_stack_id` | React to card transitions across stacks |
| `on_sync_complete` | `board_id, stacks` | Inspect fresh Deck payloads (e.g. due-date alerts) |

## Minimal Example

```python
from deck_kanban.plugins.base import DeckPlugin, PluginMetadata

class AuditLoggerPlugin(DeckPlugin):
    metadata = PluginMetadata(
        plugin_id="audit_logger",
        name="Card Transition Logger",
        version="1.0.0",
        author="Community",
        hooks=("on_card_moved",),
    )

    def on_card_moved(self, board_id, card_id, source_stack_id, target_stack_id):
        print(f"Card {card_id} moved {source_stack_id} -> {target_stack_id}")

def create_plugin(app):
    return AuditLoggerPlugin(app)
```
