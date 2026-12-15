import { Component, type ReactNode } from 'react';
import { ArrowLeft, RefreshCw, PanelsTopLeft } from 'lucide-react';
import { APP_INFO } from '../lib/app-info';
import { useUiText } from '../lib/ui-language';
import './ScreenRecovery.css';

interface Props { children: ReactNode; onBack?: () => void }

// Keep the navigation stack and sibling screens mounted. Never save, display or
// transmit error messages: they can contain arbitrary forum content and URLs.
export default class ScreenRecovery extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch() {
    if (!this.props.onBack) {
      // Even the fallback is an interactive screen. Disarm the native startup
      // timer when rendering failed before App's ready effect could run.
      try { window.OpenOriginAndroid?.ready?.(); } catch { /* Bridge unavailable. */ }
    }
  }

  private retry = () => this.setState({ failed: false });
  private home = () => {
    try { history.replaceState({}, '', '#home'); }
    catch { window.location.replace(window.location.pathname + '#home'); }
    this.retry();
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return <RecoveryCard retry={this.retry} leave={this.props.onBack || this.home} isRoot={!this.props.onBack} />;
  }
}

function RecoveryCard({ retry, leave, isRoot }: { retry: () => void; leave: () => void; isRoot: boolean }) {
  const { t } = useUiText();
  return <section className="oo-recovery" aria-label={t('页面恢复')}>
    <div>
      <span aria-hidden="true"><PanelsTopLeft size={28} /></span>
      <h1 role="alert">{t('这个页面暂时无法显示')}</h1>
      <p>{t('可以重新打开页面。如果刚才提交过内容，请先检查结果，避免重复提交。')}</p>
      <button type="button" onClick={retry}><RefreshCw size={18} />{t('重新打开')}</button>
      <button type="button" onClick={leave}><ArrowLeft size={18} />{t(isRoot ? '回到首页' : '返回上一页')}</button>
      <small>OpenOrigin {APP_INFO.version} · {isRoot ? 'UI-01' : 'UI-02'}</small>
    </div>
  </section>;
}
