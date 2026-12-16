// The host renderer the History and Settings mount tests share: React's own reconciler over plain host
// objects, the way src/ui/__tests__/transcript-hot-path.test.tsx does. NitroUI's native modules are plain host
// types (src/screens/learn/__tests__/nativeHarness.ts), so a test reads props and calls gesture handlers directly.

import { createRequire } from 'node:module'

export interface Host {
  type: string
  props: Record<string, unknown>
  children: Host[]
  parent: Host | null
}

export function makeRenderer() {
  const fromApp = createRequire(import.meta.url)
  const fromRenderer = createRequire(fromApp.resolve('nitro-ui-renderer/package.json'))
  const createReconciler = fromRenderer('react-reconciler') as (config: unknown) => any
  let priority = 32
  const append = (parent: Host, child: Host) => {
    child.parent = parent
    parent.children.push(child)
  }
  const remove = (parent: Host, child: Host) => {
    parent.children.splice(parent.children.indexOf(child), 1)
  }
  const config = {
    supportsMutation: true,
    supportsPersistence: false,
    supportsHydration: false,
    supportsMicrotasks: true,
    isPrimaryRenderer: true,
    noTimeout: -1,
    createInstance: (type: string, props: Record<string, unknown>) =>
      ({
        type,
        props,
        children: [],
        parent: null,
        getFrame: () => ({ x: 0, y: 0, width: 390, height: 844 }),
        getFrameInWindow: () => ({ x: 0, y: 400, width: 390, height: 72 }),
        setTranslation() {},
        setScale() {},
        setBackgroundColor() {},
        focus() {},
        animate: () => ({ startAnimation() {} }),
        animateSpring: () => ({ startAnimation() {} }),
      }) as unknown as Host,
    createTextInstance() {
      throw new Error('text instances are never used')
    },
    shouldSetTextContent: (type: string) => type === 'Text',
    appendInitialChild: append,
    appendChild: append,
    appendChildToContainer: append,
    insertBefore(parent: Host, child: Host, before: Host) {
      child.parent = parent
      parent.children.splice(parent.children.indexOf(before), 0, child)
    },
    insertInContainerBefore(parent: Host, child: Host, before: Host) {
      config.insertBefore(parent, child, before)
    },
    removeChild: remove,
    removeChildFromContainer: remove,
    clearContainer(container: Host) {
      container.children = []
    },
    commitUpdate(instance: Host, _type: string, _prev: unknown, next: Record<string, unknown>) {
      instance.props = next
    },
    commitTextUpdate() {},
    finalizeInitialChildren: () => false,
    getRootHostContext: () => ({}),
    getChildHostContext: (parent: unknown) => parent,
    getPublicInstance: (instance: Host) => instance,
    prepareForCommit: () => null,
    resetAfterCommit() {},
    preparePortalMount() {},
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    scheduleMicrotask: queueMicrotask,
    setCurrentUpdatePriority(p: number) {
      priority = p
    },
    getCurrentUpdatePriority: () => priority,
    resolveUpdatePriority: () => priority,
    shouldAttemptEagerTransition: () => false,
    trackSchedulerEvent() {},
    resolveEventType: () => null,
    resolveEventTimeStamp: () => performance.now(),
    requestPostPaintCallback() {},
    maySuspendCommit: () => false,
    preloadInstance: () => false,
    startSuspendingCommit() {},
    suspendInstance() {},
    waitForCommitToBeReady: () => null,
    detachDeletedInstance() {},
    hideInstance() {},
    unhideInstance() {},
    resetFormInstance() {},
    NotPendingTransition: null,
    HostTransitionContext: { $$typeof: Symbol.for('react.context'), Provider: null, Consumer: null, _currentValue: null, _currentValue2: null, _threadCount: 0 },
    getInstanceFromNode: () => null,
    beforeActiveInstanceBlur() {},
    afterActiveInstanceBlur() {},
    prepareScopeUpdate() {},
    getInstanceFromScope: () => null,
  }
  const reconciler = createReconciler(config)
  const root: Host = { type: 'root', props: {}, children: [], parent: null }
  const errors: unknown[] = []
  const onError = (e: unknown) => errors.push(e)
  const container = reconciler.createContainer(root, 0, null, false, null, '', onError, onError, onError, () => {}, null)
  return {
    root,
    errors,
    render(element: unknown) {
      reconciler.updateContainerSync(element, container, null, null)
      reconciler.flushSyncWork()
    },
  }
}

export function allText(host: Host, out: string[] = []): string[] {
  // The native English line (MotionText, src/ui/transcript/EnglishLine.tsx) carries its string as a prop.
  if (host.type === 'MotionText' && typeof host.props.text === 'string') out.push(host.props.text)
  if (host.type === 'Text') {
    const c = host.props.children ?? host.props.text
    out.push(Array.isArray(c) ? c.join('') : String(c))
  }
  if (host.type === 'TextInput' && typeof host.props.placeholder === 'string') out.push(`[${host.props.placeholder}]`)
  for (const child of host.children) allText(child, out)
  return out
}
