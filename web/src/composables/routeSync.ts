/**
 * Keeps the URL and the active tab in sync in both directions (v2 had the route watcher disabled, so
 * back/forward did not change the open sutta - A7).
 */
import { watch } from 'vue'
import type { Router } from 'vue-router'
import { useTabs } from '@/stores/tabs'
import { useAudio } from '@/stores/audio'
import { useTree } from '@/stores/tree'
import { parseEIndStr, isLanguage } from '@shared/routes'

// ?whole=1 in the url: the whole text at once, as the links of the dictionary pane open it
const wholeOf = (route: { query: Record<string, unknown> }) => route.query.whole === '1'

export function useRouteSync(router: Router) {
  const tabs = useTabs(), audio = useAudio(), tree = useTree()
  watch(() => router.currentRoute.value, async route => {
    if (route.name !== 'Home') return
    const key = String(route.params.key || '')
    if (!key) return
    const whole = wholeOf(route)
    tabs.wholeMode = whole // stays on while clicking around (the text urls carry ?whole=1)
    const i = key === tabs.activeKey ? tabs.activeInd : tabs.findTab(key)
    if (i >= 0) {
      const tab = tabs.tabList[i]
      if (key !== tabs.activeKey) tabs.setActive(i)
      // the text already open: only a ?whole=1 added to its url does something (the whole text loads, at its passage)
      if (whole && !tab.whole && tab.node) await tabs.replaceActive({ key, eInd: tab.eInd, language: tab.language, whole })
      return
    }
    if (!(await tree.getNode(key).catch(() => null))) { // unknown key -> not found view (url kept)
      router.replace({ name: 'NotFound', params: { pathMatch: route.path.slice(1).split('/') }, query: route.query })
      return
    }
    const language = isLanguage(route.params.language) ? route.params.language : undefined
    const tab = await tabs.openTab({ key, eInd: parseEIndStr(String(route.params.eIndStr || '')), language, languageColumn: !!language, whole })
    if (route.query.playAudio && tab.node) audio.startEntry(tab.node.file, tab.eInd, tab.uid)
  }, { immediate: true })

  // also on openCount: opening the already active sutta from a search page must still navigate to it
  watch([() => tabs.activeKey, () => tabs.openCount], ([key]) => {
    const route = router.currentRoute.value
    if (!key) {
      if (route.name === 'Home') router.replace('/')
      return
    }
    if (route.name !== 'Home' || route.params.key !== key) router.push('/' + key + (tabs.activeTab?.whole ? '?whole=1' : ''))
  })
}
