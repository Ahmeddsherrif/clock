/**
 * The start-up manifest: every module that has to be started, in the order it must start.
 *
 * ORDER MATTERS: a module may rely on anything started above it. Consecutive modules of one feature folder form a
 * phase, so adding a feature means adding one entry inside its phase (or a new phase), never editing main.js.
 * Each entry is { id, start }; `id` shows up in the console if that module fails to start.
 */
import { init as initCoreConstants } from "../core/constants.js";
import { init as initConfigEnvironment } from "../config/environment.js";
import { init as initStateSchema } from "../state/schema.js";
import { init as initStateLoadAndBackups } from "../state/load-and-backups.js";
import { init as initSyncTabChannel } from "../sync/tab-channel.js";
import { init as initPlatformWallpaperMode } from "../platform/wallpaper-mode.js";
import { init as initSyncCloud } from "../sync/cloud.js";
import { init as initSyncPersistence } from "../sync/persistence.js";
import { init as initStateDailyState } from "../state/daily-state.js";
import { init as initSyncSyncControls } from "../sync/sync-controls.js";
import { init as initDialFace } from "../dial/face.js";
import { init as initComponentsTimePicker } from "../components/time-picker.js";
import { init as initDialLanes } from "../dial/lanes.js";
import { init as initDialLeaderLines } from "../dial/leader-lines.js";
import { init as initDialPillLayout } from "../dial/pill-layout.js";
import { init as initInteractionsDragEvent } from "../interactions/drag-event.js";
import { init as initInteractionsFocusAndKeyboard } from "../interactions/focus-and-keyboard.js";
import { init as initInteractionsDragHandles } from "../interactions/drag-handles.js";
import { init as initInteractionsHandleButtons } from "../interactions/handle-buttons.js";
import { init as initEventsCategoryPicker } from "../events/category-picker.js";
import { init as initEventsQuickAdd } from "../events/quick-add.js";
import { init as initInteractionsAddFromDial } from "../interactions/add-from-dial.js";
import { init as initComponentsUndoBar } from "../components/undo-bar.js";
import { init as initTimersTimers } from "../timers/timers.js";
import { init as initSidebarReadoutAndPanel } from "../sidebar/readout-and-panel.js";
import { init as initGaugesModel } from "../gauges/model.js";
import { init as initGaugesView } from "../gauges/view.js";
import { init as initGaugesGestures } from "../gauges/gestures.js";
import { init as initSidebarAgendaList } from "../sidebar/agenda-list.js";
import { init as initAudioChimePlayer } from "../audio/chime-player.js";
import { init as initSchedulerMinuteEvents } from "../scheduler/minute-events.js";
import { init as initSchedulerKeepAlive } from "../scheduler/keep-alive.js";
import { init as initSettingsPanelElements } from "../settings/panel-elements.js";
import { init as initSettingsClockSize } from "../settings/clock-size.js";
import { init as initSettingsRefreshUi } from "../settings/refresh-ui.js";
import { init as initSettingsSearch } from "../settings/search.js";
import { init as initTooltips } from "../ui/tooltips.js";
import { init as initSettingsFlyout } from "../settings/flyout.js";
import { init as initSettingsControls } from "../settings/controls.js";
import { init as initWindowsWindowState } from "../windows/window-state.js";
import { init as initEventsEventSettings } from "../events/event-settings.js";
import { init as initEventsContextMenu } from "../events/context-menu.js";
import { init as initWindowsEventsWindow } from "../windows/events-window.js";
import { init as initSettingsTimerList } from "../settings/timer-list.js";
import { init as initSettingsImportExport } from "../settings/import-export.js";
import { init as initViewsSettingsPanelToggle } from "../views/settings-panel-toggle.js";
import { init as initViewsVisibilityMenu } from "../views/visibility-menu.js";
import { init as initViewsCategoryDropdown } from "../views/category-dropdown.js";
import { init as initViewControls } from "../views/view-controls.js";
import { init as initAppGlobalShortcuts } from "../app/global-shortcuts.js";
import { init as initTemplatesDayInstances } from "../templates/day-instances.js";
import { init as initTemplatesManagerViews } from "../templates/manager-views.js";
import { init as initTemplatesActions } from "../templates/actions.js";
import { init as initTemplatesModes } from "../templates/modes.js";
import { init as initTemplatesTimeTravel } from "../templates/time-travel.js";
import { init as initSyncIncomingChanges } from "../sync/incoming-changes.js";
import { init as initUnscheduledCardsModel } from "../unscheduled/cards-model.js";
import { init as initUnscheduledCardsView } from "../unscheduled/cards-view.js";
import { init as initUnscheduledCardsDrag } from "../unscheduled/cards-drag.js";
import { init as initUnscheduledPopups } from "../unscheduled/popups.js";
import { init as initUnscheduledAddCard } from "../unscheduled/add-card.js";
import { init as initNotebook } from "../unscheduled/notebook.js";
import { init as initStressors } from "../unscheduled/stressors.js";
import { kindModules } from "./kind-modules.js";
import { initHeaderToggle } from "../ui/add-mode.js";
import { init as initCalendar } from "../calendar/calendar-view.js";
import { init as initDialBuildFace } from "../dial/build-face.js";
import { init as initWindowsEventsList } from "../windows/events-list.js";
import { init as initWorkspace } from "../ui/workspace.js";
import { init as initAutoHideBars } from "../ui/auto-hide-bars.js";
import { init as initLayout } from "../ui/layout.js";
import { init as initDraftPad } from "../unscheduled/draft-pad.js";
import { init as initHabits, start as startHabits } from "../habits/habits.js";
import { init as initHabitTracker } from "../habits/tracker.js";
import { init as initBottomBar } from "../ui/bottom-bar.js";
import { init as initAppStart } from "../app/start.js";
import { init as initUiSetup } from "../ui/setup.js";
import { init as initUiDropdowns } from "../ui/dropdowns.js";
import { init as initUiDrawers } from "../ui/drawers.js";
import { init as initUiAddTimerPopup } from "../ui/add-timer-popup.js";
import { init as initUiViewportHeight } from "../ui/viewport-height.js";

/** @type {{ name: string, modules: { id: string, start: () => void, note?: string }[] }[]} */
export const PHASES = [
  { name: "core", modules: [
    { id: "core/constants", start: initCoreConstants },
  ] },
  { name: "config", modules: [
    { id: "config/environment", start: initConfigEnvironment },
  ] },
  { name: "state", modules: [
    { id: "state/schema", start: initStateSchema },
    { id: "state/load-and-backups", start: initStateLoadAndBackups },
  ] },
  { name: "sync", modules: [
    { id: "sync/tab-channel", start: initSyncTabChannel },
  ] },
  { name: "platform", modules: [
    { id: "platform/wallpaper-mode", start: initPlatformWallpaperMode },
  ] },
  { name: "sync", modules: [
    { id: "sync/cloud", start: initSyncCloud },
    { id: "sync/persistence", start: initSyncPersistence },
  ] },
  { name: "state", modules: [
    { id: "state/daily-state", start: initStateDailyState },
  ] },
  { name: "sync", modules: [
    { id: "sync/sync-controls", start: initSyncSyncControls },
  ] },
  { name: "dial", modules: [
    { id: "dial/face", start: initDialFace },
  ] },
  { name: "components", modules: [
    { id: "components/time-picker", start: initComponentsTimePicker },
  ] },
  { name: "dial", modules: [
    { id: "dial/lanes", start: initDialLanes },
    { id: "dial/leader-lines", start: initDialLeaderLines },
    { id: "dial/pill-layout", start: initDialPillLayout },
  ] },
  { name: "interactions", modules: [
    { id: "interactions/drag-event", start: initInteractionsDragEvent },
    { id: "interactions/focus-and-keyboard", start: initInteractionsFocusAndKeyboard },
    { id: "interactions/drag-handles", start: initInteractionsDragHandles },
    { id: "interactions/handle-buttons", start: initInteractionsHandleButtons },
  ] },
  { name: "events", modules: [
    { id: "events/category-picker", start: initEventsCategoryPicker },
    { id: "events/quick-add", start: initEventsQuickAdd },
  ] },
  { name: "interactions", modules: [
    { id: "interactions/add-from-dial", start: initInteractionsAddFromDial },
  ] },
  { name: "components", modules: [
    { id: "components/undo-bar", start: initComponentsUndoBar },
  ] },
  { name: "timers", modules: [
    { id: "timers/timers", start: initTimersTimers },
  ] },
  { name: "sidebar", modules: [
    { id: "sidebar/readout-and-panel", start: initSidebarReadoutAndPanel },
  ] },
  { name: "gauges", modules: [
    { id: "gauges/model", start: initGaugesModel },
    { id: "gauges/view", start: initGaugesView },
    { id: "gauges/gestures", start: initGaugesGestures },
  ] },
  { name: "sidebar", modules: [
    { id: "sidebar/agenda-list", start: initSidebarAgendaList },
  ] },
  { name: "audio", modules: [
    { id: "audio/chime-player", start: initAudioChimePlayer },
  ] },
  { name: "scheduler", modules: [
    { id: "scheduler/minute-events", start: initSchedulerMinuteEvents },
    { id: "scheduler/keep-alive", start: initSchedulerKeepAlive },
  ] },
  { name: "settings", modules: [
    { id: "settings/panel-elements", start: initSettingsPanelElements },
    { id: "settings/clock-size", start: initSettingsClockSize },
    { id: "settings/refresh-ui", start: initSettingsRefreshUi },
    { id: "settings/search", start: initSettingsSearch },
    { id: "settings/flyout", start: initSettingsFlyout },
  ] },
  { name: "ui", modules: [
    { id: "ui/tooltips", start: initTooltips },
  ] },
  { name: "settings", modules: [
    { id: "settings/controls", start: initSettingsControls },
  ] },
  { name: "windows", modules: [
    { id: "windows/window-state", start: initWindowsWindowState },
  ] },
  { name: "events", modules: [
    { id: "events/event-settings", start: initEventsEventSettings },
    { id: "events/context-menu", start: initEventsContextMenu },
  ] },
  { name: "windows", modules: [
    { id: "windows/events-window", start: initWindowsEventsWindow },
  ] },
  { name: "settings", modules: [
    { id: "settings/timer-list", start: initSettingsTimerList },
    { id: "settings/import-export", start: initSettingsImportExport },
  ] },
  { name: "views", modules: [
    { id: "views/settings-panel-toggle", start: initViewsSettingsPanelToggle },
    { id: "views/visibility-menu", start: initViewsVisibilityMenu },
    { id: "views/category-dropdown", start: initViewsCategoryDropdown },
    { id: "views/view-controls", start: initViewControls },
  ] },
  { name: "app", modules: [
    { id: "app/global-shortcuts", start: initAppGlobalShortcuts },
  ] },
  { name: "templates", modules: [
    { id: "templates/day-instances", start: initTemplatesDayInstances },
    { id: "templates/manager-views", start: initTemplatesManagerViews },
    { id: "templates/actions", start: initTemplatesActions },
    { id: "templates/modes", start: initTemplatesModes },
    { id: "templates/time-travel", start: initTemplatesTimeTravel },
  ] },
  { name: "sync", modules: [
    { id: "sync/incoming-changes", start: initSyncIncomingChanges },
  ] },
  { name: "unscheduled", modules: [
    { id: "unscheduled/cards-model", start: initUnscheduledCardsModel },
    { id: "unscheduled/cards-view", start: initUnscheduledCardsView },
    { id: "unscheduled/cards-drag", start: initUnscheduledCardsDrag },
    { id: "unscheduled/popups", start: initUnscheduledPopups },
    { id: "unscheduled/add-card", start: initUnscheduledAddCard },
    { id: "unscheduled/stressors", start: initStressors },
    { id: "unscheduled/notebook", start: initNotebook },
  ] },
  { name: "habits", modules: [
    { id: "habits/habits", start: initHabits },
  ] },
  { name: "dial", modules: [
    { id: "dial/build-face", start: initDialBuildFace },
  ] },
  { name: "kinds", modules: kindModules() },   // every extra kind (places, ...): listed once in app/kind-modules.js
  { name: "ui", modules: [
    { id: "ui/add-mode:initHeaderToggle", start: initHeaderToggle },
  ] },
  { name: "calendar", modules: [
    { id: "calendar/calendar-view", start: initCalendar },
  ] },
  { name: "windows", modules: [
    { id: "windows/events-list", start: initWindowsEventsList },
  ] },
  { name: "ui", modules: [
    { id: "ui/workspace", start: initWorkspace },
    { id: "ui/auto-hide-bars", start: initAutoHideBars },
  ] },
  { name: "unscheduled", modules: [
    { id: "unscheduled/draft-pad", start: initDraftPad, note: "after the workspace: its button sits in the bottom bar" },
  ] },
  { name: "ui", modules: [
    { id: "ui/layout", start: initLayout },
  ] },
  { name: "habits", modules: [
    { id: "habits/habits:start", start: startHabits },
    { id: "habits/tracker", start: initHabitTracker },
  ] },
  { name: "ui", modules: [
    { id: "ui/bottom-bar", start: initBottomBar, note: "after the habits, layout and workspace modules: it regroups the bottom bar they built" },
  ] },
  { name: "app", modules: [
    { id: "app/start", start: initAppStart },
  ] },
  { name: "ui", modules: [
    { id: "ui/setup", start: initUiSetup },
    { id: "ui/dropdowns", start: initUiDropdowns },
    { id: "ui/drawers", start: initUiDrawers },
    { id: "ui/add-timer-popup", start: initUiAddTimerPopup },
    { id: "ui/viewport-height", start: initUiViewportHeight },
  ] },
];
