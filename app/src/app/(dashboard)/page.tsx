import { loadScripts } from '../../lib/scripts.server'
import Overview from '../../modules/Overview'

export default async function Page() {
  return <Overview scripts={await loadScripts()} />
}
