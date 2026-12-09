import { formatPhone } from '../../services/api/phone';
import { FileInput } from '../../components/FileInput';
import { errorText } from '../../services/http/serverMessages';
import { t } from '../../i18n';
import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Link } from 'react-router-dom';
import { Plus, ArrowUpRight, Users } from 'lucide-react';
import { useWorkspace } from '../../hooks/useWorkspace';
import { useCommand, useLinkActions } from '../../hooks/useService';
import { PageHead, DataTable, State, Dialog, Badge } from '../../components/UI';
import { Form } from '../../components/Form';
export function LinkedUsers() {
  const { query, db, user, setSelected } = useWorkspace();
  const cmd = useCommand();
  const links = useLinkActions();
  const [modal, setModal] = useState<'new' | 'accept' | null>(null);
  const [code, setCode] = useState('');
  const [scanned, setScanned] = useState('');
  const [scanError, setScanError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <PageHead
        title={t('Người được chăm sóc')}
        description={t('Quản lý tối đa 3 liên kết đang hoạt động.')}
        actions={
          !user.orgId && (
            <>
              <button className="btn" onClick={() => setModal('accept')}>
                {t('Nhập mã liên kết')}
              </button>
              <button className="btn primary" onClick={() => setModal('new')}>
                <Plus size={16} />
                {t('Thêm người thân')}
              </button>
            </>
          )
        }
      />
      <State loading={query.isPending} error={query.error} retry={() => query.refetch()}>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        <div className="grid" style={{ marginBottom: 24 }}>
          {db?.people
            .filter((p) => p.role === 'VisuallyImpaired')
            .map((p) => (
              <section className="glass card stack" key={p.id}>
                <div className="row between">
                  <span className="icon-tile">
                    <Users size={22} />
                  </span>
                  <Badge tone={p.active ? 'green' : 'amber'}>
                    {p.active ? t('Đang liên kết') : t('Đã ngừng hoạt động')}
                  </Badge>
                </div>
                <h2>{p.name}</h2>
                <p className="muted">{formatPhone(p.phone) || t('Chưa có số điện thoại')}</p>
                <div className="row">
                  <Link className="btn" to="/caregiver/map" onClick={() => setSelected(p.id)}>
                    {t('Theo dõi')} <ArrowUpRight size={16} />
                  </Link>
                  {!user.orgId &&
                    db.links.some(
                      (l) => l.viuId === p.id && l.caregiverId === user.id && l.primary,
                    ) && (
                      <button
                        className="btn"
                        onClick={async () => {
                          try {
                            setCode(await links.generate(p.id));
                          } catch (e) {
                            setError(errorText(e));
                          }
                        }}
                      >
                        {t('Tạo mã QR demo')}
                      </button>
                    )}
                </div>
              </section>
            ))}
        </div>
        <DataTable
          title={t('Danh sách liên kết')}
          rows={db?.people.filter((p) => p.role === 'VisuallyImpaired') ?? []}
          searchText={(p) => p.name + ' ' + p.email}
          columns={[
            { label: t('Họ và tên'), render: (p) => p.name },
            { label: 'Email', render: (p) => p.email },
            { label: t('Phạm vi'), render: (p) => (p.orgId ? t('Trung tâm') : t('Gia đình')) },
            {
              label: t('Vai trò của bạn'),
              render: (p) =>
                db?.links.find((l) => l.caregiverId === user.id && l.viuId === p.id)?.primary
                  ? t('Chăm sóc chính')
                  : t('Chăm sóc phụ'),
            },
          ]}
        />
      </State>
      {modal && (
        <Dialog
          title={modal === 'new' ? t('Thêm người thân') : t('Nhập mã liên kết demo')}
          onClose={() => setModal(null)}
        >
          {modal === 'new' ? (
            <Form
              fields={[
                { key: 'name', label: t('Họ và tên'), required: true, min: 2, max: 200 },
                { key: 'email', label: 'Email', type: 'email', required: true },
                { key: 'phone', label: t('Số điện thoại') },
              ]}
              onSubmit={async (v) => {
                await cmd.mutateAsync({
                  type: 'person',
                  person: {
                    id: crypto.randomUUID(),
                    name: String(v.name),
                    email: String(v.email),
                    phone: String(v.phone),
                    role: 'VisuallyImpaired',
                    orgId: '',
                    active: true,
                  },
                });
                setModal(null);
              }}
            />
          ) : (
            <div className="stack">
              <label className="field">
                {t('Đọc mã từ ảnh QR · JPG/PNG dưới 5 MB')}
                <FileInput
                  accept="image/png,image/jpeg"
                  disabled={scanning}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setScanning(true);
                    setScanError('');
                    try {
                      setScanned(await links.scan(file));
                    } catch (error) {
                      setScanError(errorText(error));
                    } finally {
                      setScanning(false);
                    }
                  }}
                />
              </label>
              {scanning && <p role="status">{t('Đang đọc mã…')}</p>}
              {scanError && (
                <p className="notice error" role="alert">
                  {scanError}
                </p>
              )}
              <Form
                key={scanned}
                initial={{ code: scanned }}
                fields={[
                  { key: 'code', label: t('Mã VA-DEMO từ người chăm sóc chính'), required: true },
                ]}
                onSubmit={async (v) => {
                  await links.accept(String(v.code));
                  setModal(null);
                }}
              />
            </div>
          )}
        </Dialog>
      )}
      {code && (
        <Dialog title={t('Mời người chăm sóc phụ')} onClose={() => setCode('')}>
          <div className="stack">
            <QRCodeSVG value={code} size={190} title={t('Mã liên kết demo')} />
            <strong className="mono">{code}</strong>
            <p>
              {t(
                'Mã dùng một lần, hết hạn sau 10 phút. Đăng nhập tài khoản người chăm sóc khác trên trình duyệt này rồi nhập mã. Đây là bản demo, chưa phải mã QR thật.',
              )}
            </p>
          </div>
        </Dialog>
      )}
    </>
  );
}
