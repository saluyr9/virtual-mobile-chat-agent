// TEST FIXTURE ONLY (used with PROVIDER_MODULE in scripts/label-check.py): behaves like the mock but REPORTS simulated=false,
// so the UI's labelling for a REAL provider can be tested. It is NOT Android. Never use outside tests.
import {MockAndroidProvider,AndroidProviderFactory} from '../provider.mjs';
class LabelFixtureProvider extends MockAndroidProvider{name='labelfixture';simulated=false;label='TEST FIXTURE (not Android)'}
AndroidProviderFactory.register('labelfixture',()=>new LabelFixtureProvider());
