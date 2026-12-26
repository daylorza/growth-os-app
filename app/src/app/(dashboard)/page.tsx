import { loadScripts } from '../../lib/scripts.server'
import Overview from '../../modules/Overview'

export default function Page() {
  return <Overview scripts={loadScripts()} />
}
