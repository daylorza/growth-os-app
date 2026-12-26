import { loadScripts } from '../../../lib/scripts.server'
import Scripts from '../../../modules/Scripts'

export default function Page() {
  return <Scripts view={loadScripts()} />
}
