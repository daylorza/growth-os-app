import { loadScripts } from '../../../lib/scripts.server'
import Scripts from '../../../modules/Scripts'

export default async function Page() {
  return <Scripts view={await loadScripts()} />
}
