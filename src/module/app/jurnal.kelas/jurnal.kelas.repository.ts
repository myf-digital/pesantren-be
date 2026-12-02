'use strict';

import { Op, Sequelize } from 'sequelize';
import moment from 'moment';
import Model from './jurnal.kelas.model';
import AppResource from '../resource/resource.model';
import AppResourceRole from '../resource.role/resource.role.model';
import KelasFormal from '../kelas.formal/kelas.formal.model';
import KelasMda from '../kelas.mda/kelas.mda.model';
import JamPelajaran from '../jam.pelajaran/jam.pelajaran.model';
import LembagaPendidikanFormal from '../lembaga.pendidikan.formal/lembaga.pendidikan.formal.model';
import LembagaPendidikanKepesantrenan from '../lembaga.pendidikan.kepesantrenan/lembaga.pendidikan.kepesantrenan.model';
import { getUserContextData } from '../../../context/userContext';
import JadwalPelajaran from '../jadwal.pelajaran/jadwal.pelajaran.model';
import Pegawai from '../pegawai/pegawai.model';
import JenisGuru from '../jenis.guru/jenis.guru.model';
import MataPelajaran from '../mata.pelajaran/mata.pelajaran.model';
import KesehatanSantri from '../kesehatan.santri/kesehatan.santri.model';
import PerizinanSantri from '../perizinan.santri/perizinan.santri.model';
import TahunAjaran from '../tahun.ajaran/tahun.ajaran.model';
import { TIMEZONE } from '../../../utils/constant';

export default class Repository {
  public async findActiveJurnal(criteria: {
    id_petugas: string;
    tanggal: string;
    id_lokasi: string;
    id_jam_pelajaran: string;
  }) {
    return await Model.findOne({
      where: {
        id_petugas: criteria.id_petugas,
        tanggal: criteria.tanggal,
        id_lokasi: criteria.id_lokasi,
        id_jam_pelajaran: criteria.id_jam_pelajaran,
        jam_selesai: null,
      },
    });
  }

  public async findOrCreateJurnal(data: {
    id_petugas: string;
    id_lokasi: string;
    id_jam_pelajaran: string;
    tanggal: string;
    jam_mulai: string;
    created_by?: string | null;
    id_jadwal?: string | null;
  }) {
    let active = await this.findActiveJurnal({
      id_petugas: data.id_petugas,
      tanggal: data.tanggal,
      id_lokasi: data.id_lokasi,
      id_jam_pelajaran: data.id_jam_pelajaran,
    });

    if (!active) {
      active = await Model.create({
        id_petugas: data.id_petugas,
        id_lokasi: data.id_lokasi,
        id_jam_pelajaran: data.id_jam_pelajaran,
        tanggal: data.tanggal,
        jam_mulai: data.jam_mulai,
        created_by: data.created_by,
        id_jadwal: data.id_jadwal,
      });
    }

    return active;
  }

  public async endJurnal(
    id_jurnal: string,
    id_petugas: string,
    payload: {
      materi: string | null;
      catatan: string | null;
      jam_selesai: string;
    }
  ) {
    const jurnal = await Model.findOne({
      where: {
        id_jurnal,
        id_petugas,
      },
    });

    if (!jurnal) {
      return null;
    }

    return await jurnal.update({
      jam_selesai: payload.jam_selesai,
      materi: payload.materi,
      catatan: payload.catatan,
    });
  }

  public async detail(condition: any) {
    return await Model.findOne({
      where: condition,
    });
  }

  public async index(data: any) {
    const userContext = getUserContextData();
    const idLembaga = data?.id_lembaga || userContext?.id_lembaga;

    const query: any = {
      order: [
        ['tanggal', 'DESC'],
        ['jam_mulai', 'DESC'],
      ],
      distinct: true,
      subQuery: false,
      include: [
        {
          model: AppResource,
          as: 'petugas',
          attributes: ['resource_id', 'full_name', 'username'],
        },
        {
          model: KelasFormal,
          as: 'kelasFormal',
          attributes: ['nama_kelas', 'id_lembaga'],
          include: [
            {
              model: LembagaPendidikanFormal,
              as: 'lembaga',
              attributes: ['id_lembaga', 'nama_lembaga'],
            },
          ],
        },
        {
          model: KelasMda,
          as: 'kelasMda',
          attributes: ['nama_kelas_mda', 'id_lembaga'],
          include: [
            {
              model: LembagaPendidikanKepesantrenan,
              as: 'lembaga',
              attributes: ['id_lembaga', 'nama_lembaga'],
            },
          ],
        },
        {
          model: JamPelajaran,
          as: 'jamPelajaran',
          attributes: ['nama_jampel', 'mulai', 'selesai'],
        },
        {
          model: JadwalPelajaran,
          as: 'jadwalPelajaran',
          required: false,
        },
      ],
      where: {},
    };

    if (data?.offset !== undefined) {
      query.offset = data.offset;
    }

    if (data?.limit !== undefined) {
      query.limit = data.limit;
    }

    const andConditions: any[] = [];

    if (data?.tanggal) {
      andConditions.push({ tanggal: data.tanggal });
    }

    if (data?.id_jam_pelajaran) {
      andConditions.push({ id_jam_pelajaran: data.id_jam_pelajaran });
    }

    if (data?.id_jadwal) {
      andConditions.push({ id_jadwal: data.id_jadwal });
    }

    if (data?.id_lokasi) {
      andConditions.push({ id_lokasi: data.id_lokasi });
    }

    if (data?.id_petugas) {
      andConditions.push({ id_petugas: data.id_petugas });
    }

    if (data?.tanggal_awal && data?.tanggal_akhir) {
      andConditions.push({
        tanggal: {
          [Op.between]: [data.tanggal_awal, data.tanggal_akhir],
        },
      });
    }

    if (idLembaga) {
      andConditions.push({
        [Op.or]: [
          { '$kelasMda.id_lembaga$': idLembaga },
          { '$kelasFormal.id_lembaga$': idLembaga },
        ],
      });
    }

    if (data?.keyword) {
      const keyword = `%${data.keyword.toLowerCase()}%`;
      andConditions.push({
        [Op.or]: [
          Sequelize.where(
            Sequelize.fn(
              'LOWER',
              Sequelize.cast(Sequelize.col('JurnalKelas.materi'), 'TEXT')
            ),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn(
              'LOWER',
              Sequelize.cast(Sequelize.col('JurnalKelas.catatan'), 'TEXT')
            ),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn('LOWER', Sequelize.col('petugas.full_name')),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn('LOWER', Sequelize.col('kelasFormal.nama_kelas')),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn('LOWER', Sequelize.col('kelasMda.nama_kelas_mda')),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn('LOWER', Sequelize.col('jamPelajaran.nama_jampel')),
            {
              [Op.like]: keyword,
            }
          ),
          Sequelize.where(
            Sequelize.fn(
              'LOWER',
              Sequelize.cast(Sequelize.col('jadwalPelajaran.hari'), 'TEXT')
            ),
            {
              [Op.like]: keyword,
            }
          ),
        ],
      });
    }

    if (andConditions.length > 0) {
      query.where = { [Op.and]: andConditions };
    }

    return await Model.findAndCountAll(query);
  }

  public async rekapGuru(data: any) {
    const userContext = getUserContextData();
    const idLembaga = data?.id_lembaga || userContext?.id_lembaga;

    let startDate: moment.Moment;
    let endDate: moment.Moment;

    if (data?.tanggal_awal && data?.tanggal_akhir) {
      startDate = moment(data.tanggal_awal, 'YYYY-MM-DD').startOf('day');
      endDate = moment(data.tanggal_akhir, 'YYYY-MM-DD').endOf('day');
    } else if (data?.bulan) {
      startDate = moment(data.bulan, 'YYYY-MM').startOf('month');
      endDate = moment(data.bulan, 'YYYY-MM').endOf('month');
    } else if (data?.tanggal) {
      startDate = moment(data.tanggal).startOf('month');
      endDate = moment(data.tanggal).endOf('month');
    } else {
      startDate = moment().startOf('month');
      endDate = moment().endOf('month');
    }

    // Periode berjalan: perhitungan hanya sampai hari ini (bukan akhir bulan)
    const todayStr = moment().tz(TIMEZONE).format('YYYY-MM-DD');
    const nowTimeStr = moment().tz(TIMEZONE).format('HH:mm:ss');
    if (endDate.format('YYYY-MM-DD') > todayStr) {
      endDate = moment(todayStr, 'YYYY-MM-DD').endOf('day');
    }

    const startDateStr = startDate.format('YYYY-MM-DD');
    const endDateStr = endDate.format('YYYY-MM-DD');

    const dayDates: Record<string, string[]> = {
      Senin: [],
      Selasa: [],
      Rabu: [],
      Kamis: [],
      Jumat: [],
      Sabtu: [],
      Ahad: [],
    };
    const dayMap: Record<number, string> = {
      0: 'Ahad',
      1: 'Senin',
      2: 'Selasa',
      3: 'Rabu',
      4: 'Kamis',
      5: 'Jumat',
      6: 'Sabtu',
    };

    let cur = startDate.clone();
    while (cur.isSameOrBefore(endDate, 'day')) {
      const dayName = dayMap[cur.day()];
      if (dayName) {
        dayDates[dayName].push(cur.format('YYYY-MM-DD'));
      }
      cur.add(1, 'day');
    }

    const jadwalWhere: any = {
      status: 'Aktif',
    };

    if (data?.id_tahunajaran) {
      jadwalWhere.id_tahunajaran = data.id_tahunajaran;
    } else {
      const activeTa = await TahunAjaran.findOne({
        where: { status: 'Aktif' },
      });
      if (activeTa) {
        jadwalWhere.id_tahunajaran = activeTa.id_tahunajaran;
      }
    }

    if (data?.id_semester) {
      jadwalWhere.id_semester = data.id_semester;
    }

    const andConditions: any[] = [];
    andConditions.push({
      [Op.or]: [
        { '$kelas_formal.status$': 'Aktif' },
        { '$kelas_mda.status$': 'Aktif' },
      ],
    });
    jadwalWhere[Op.and] = andConditions;

    const jadwalList = await JadwalPelajaran.findAll({
      where: jadwalWhere,
      include: [
        {
          model: JenisGuru,
          as: 'jenis_guru',
          required: true,
          include: [
            {
              model: Pegawai,
              as: 'pegawai',
              required: true,
              attributes: ['id_pegawai', 'nama_lengkap', 'nip', 'nik'],
            },
            {
              model: MataPelajaran,
              as: 'mata_pelajaran',
              required: false,
              attributes: ['id_mapel', 'nama_mapel'],
            },
          ],
        },
        {
          model: KelasFormal,
          as: 'kelas_formal',
          required: false,
          attributes: ['id_kelas', 'nama_kelas', 'id_lembaga', 'status'],
          include: [
            {
              model: LembagaPendidikanFormal,
              as: 'lembaga',
              required: false,
              attributes: ['id_lembaga', 'nama_lembaga'],
            },
          ],
        },
        {
          model: KelasMda,
          as: 'kelas_mda',
          required: false,
          attributes: ['id_kelas_mda', 'nama_kelas_mda', 'id_lembaga', 'status'],
          include: [
            {
              model: LembagaPendidikanKepesantrenan,
              as: 'lembaga',
              required: false,
              attributes: ['id_lembaga', 'nama_lembaga'],
            },
          ],
        },
        {
          model: JamPelajaran,
          as: 'jam_pelajaran',
          required: false,
          attributes: [
            'id_jampel',
            'nama_jampel',
            'mulai',
            'selesai',
            'id_lembaga',
          ],
        },
      ],
    });

    const parseTimeToSeconds = (timeVal?: string | null): number | null => {
      if (!timeVal) return null;
      const parts = String(timeVal).trim().split(':').map(Number);
      if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
      const [h, m, s = 0] = parts;
      return h * 3600 + m * 60 + s;
    };

    const teacherMap: { [key: string]: any } = {};
    const teacherScheduledSessions: {
      [key: string]: Array<{
        date: string;
        id_jadwal: string;
        id_jam_pelajaran: string;
        id_lokasi: string;
        mulaiSec: number | null;
        selesaiSec: number | null;
      }>;
    } = {};

    interface ScheduledSlotInfo {
      id_pegawai: string;
      id_jadwal: string;
      id_jam_pelajaran: string;
      id_lokasi: string;
      mulaiSec: number | null;
      selesaiSec: number | null;
    }

    const jadwalInfoMap = new Map<string, ScheduledSlotInfo>();
    const scheduledSessionSet = new Set<string>();
    const classDateSessionsMap = new Map<string, ScheduledSlotInfo[]>();
    const teacherDateSessionsMap = new Map<string, ScheduledSlotInfo[]>();
    const allScheduledLokasiSet = new Set<string>();

    for (const j of jadwalList) {
      const row = j.toJSON ? j.toJSON() : j;
      const pegawai = row.jenis_guru?.pegawai;
      if (!pegawai || !pegawai.id_pegawai) continue;

      const jadwalLembagaId =
        row.kelas_formal?.id_lembaga ||
        row.kelas_mda?.id_lembaga ||
        row.jam_pelajaran?.id_lembaga ||
        row.kelas_formal?.lembaga?.id_lembaga ||
        row.kelas_mda?.lembaga?.id_lembaga;

      if (
        idLembaga &&
        jadwalLembagaId &&
        String(jadwalLembagaId) !== String(idLembaga)
      ) {
        continue;
      }

      const pId = pegawai.id_pegawai;
      if (!teacherMap[pId]) {
        teacherMap[pId] = {
          id_pegawai: pId,
          nip: pegawai.nip || '-',
          nama: pegawai.nama_lengkap || 'Guru',
          nama_guru: pegawai.nama_lengkap || 'Guru',
          wajib_hadir: 0,
          jadwal_mingguan: 0,
          hadir: 0,
          sakit: 0,
          izin: 0,
          alfa: 0,
          jml_absen: 0,
          lembaga_nama:
            row.kelas_formal?.lembaga?.nama_lembaga ||
            row.kelas_mda?.lembaga?.nama_lembaga ||
            '-',
        };
        teacherScheduledSessions[pId] = [];
      }

      const hari = row.hari;
      const dates = dayDates[hari] || [];
      teacherMap[pId].jadwal_mingguan += 1;

      const idLokasi =
        row.id_kelas ||
        row.kelas_formal?.id_kelas ||
        row.kelas_mda?.id_kelas_mda;

      const mulaiSec = parseTimeToSeconds(row.jam_pelajaran?.mulai);
      const selesaiSec = parseTimeToSeconds(row.jam_pelajaran?.selesai);

      const jamSelesai: string | undefined = row.jam_pelajaran?.selesai
        ? moment(row.jam_pelajaran.selesai, ['HH:mm:ss', 'HH:mm']).format(
            'HH:mm:ss'
          )
        : undefined;

      const slotInfo: ScheduledSlotInfo = {
        id_pegawai: pId,
        id_jadwal: row.id_jadwal,
        id_jam_pelajaran: row.id_jam_pelajaran,
        id_lokasi: idLokasi,
        mulaiSec,
        selesaiSec,
      };
      jadwalInfoMap.set(row.id_jadwal, slotInfo);
      if (idLokasi) {
        allScheduledLokasiSet.add(idLokasi);
      }

      for (const d of dates) {
        // Sesi hari ini yang belum selesai belum dihitung sebagai wajib hadir
        if (d === todayStr && jamSelesai && nowTimeStr < jamSelesai) {
          continue;
        }

        teacherMap[pId].wajib_hadir += 1;
        teacherScheduledSessions[pId].push({
          date: d,
          id_jadwal: row.id_jadwal,
          id_jam_pelajaran: row.id_jam_pelajaran,
          id_lokasi: idLokasi,
          mulaiSec,
          selesaiSec,
        });

        scheduledSessionSet.add(`${pId}_${d}_${row.id_jadwal}`);

        if (idLokasi) {
          const classDateKey = `${d}_${idLokasi}`;
          if (!classDateSessionsMap.has(classDateKey)) {
            classDateSessionsMap.set(classDateKey, []);
          }
          classDateSessionsMap.get(classDateKey)!.push(slotInfo);
        }

        const teacherDateKey = `${pId}_${d}`;
        if (!teacherDateSessionsMap.has(teacherDateKey)) {
          teacherDateSessionsMap.set(teacherDateKey, []);
        }
        teacherDateSessionsMap.get(teacherDateKey)!.push(slotInfo);
      }
    }

    const teacherIds = Object.keys(teacherMap);
    const teacherSeconds: Record<string, number> = {};

    if (teacherIds.length > 0) {
      try {
        // Map 1-to-Many: satu akun resource bisa memiliki beberapa id_pegawai (multi-role)
        const resourceToPegawaiSet = new Map<string, Set<string>>();
        const addResourcePegawai = (
          resourceId?: string | null,
          pegawaiId?: string | null
        ) => {
          if (!resourceId || !pegawaiId) return;
          if (!resourceToPegawaiSet.has(resourceId)) {
            resourceToPegawaiSet.set(resourceId, new Set<string>());
          }
          resourceToPegawaiSet.get(resourceId)!.add(pegawaiId);
        };

        // 1. Direct mapping jika id_petugas langsung menyimpan id_pegawai
        for (const tId of teacherIds) {
          addResourcePegawai(tId, tId);
        }

        // 2. Fetch dari AppResourceRole (multi-pegawai mapping)
        const resourceRoles = await AppResourceRole.findAll({
          where: {
            id_pegawai: { [Op.in]: teacherIds },
          },
          attributes: ['resource_id', 'id_pegawai'],
          raw: true,
        });

        for (const rr of resourceRoles) {
          const r = rr as any;
          addResourcePegawai(r.resource_id, r.id_pegawai);
        }

        // 3. Fetch dari AppResource (legacy id_eksternal mapping, aktif maupun nonaktif)
        const resources = await AppResource.findAll({
          where: {
            id_eksternal: { [Op.in]: teacherIds },
          },
          attributes: ['resource_id', 'id_eksternal'],
          raw: true,
        });

        for (const res of resources) {
          const r = res as any;
          addResourcePegawai(r.resource_id, r.id_eksternal);
        }

        const allResourceIds = Array.from(resourceToPegawaiSet.keys());
        const allScheduledJadwalIds = Array.from(jadwalInfoMap.keys());
        const allScheduledLokasiIds = Array.from(allScheduledLokasiSet);

        const jurnalOrConditions: any[] = [];
        if (allScheduledJadwalIds.length > 0) {
          // Menangkap seluruh jurnal yang tertaut ke jadwal guru ini,
          // termasuk jurnal yang diinput oleh guru pengganti / akun multi-role
          jurnalOrConditions.push({
            id_jadwal: { [Op.in]: allScheduledJadwalIds },
          });
        }
        if (allScheduledLokasiIds.length > 0) {
          // Menangkap jurnal yang belum direkonsiliasi (id_jadwal IS NULL) di kelas terjadwal
          jurnalOrConditions.push({
            id_jadwal: null,
            id_lokasi: { [Op.in]: allScheduledLokasiIds },
          });
        }
        if (allResourceIds.length > 0) {
          // Menangkap jurnal yang belum direkonsiliasi berdasarkan petugas
          jurnalOrConditions.push({
            id_jadwal: null,
            id_petugas: { [Op.in]: allResourceIds },
          });
        }

        let jurnals: any[] = [];
        if (jurnalOrConditions.length > 0) {
          jurnals = await Model.findAll({
            where: {
              tanggal: {
                [Op.between]: [startDateStr, endDateStr],
              },
              [Op.or]: jurnalOrConditions,
            },
            attributes: [
              'id_jurnal',
              'id_petugas',
              'tanggal',
              'jam_mulai',
              'jam_selesai',
              'id_jam_pelajaran',
              'id_lokasi',
              'id_jadwal',
            ],
          });
        }

        const matchedSessionSlots = new Set<string>();

        // Urutkan agar jurnal dengan id_jadwal diproses lebih dulu sebelum fallback unlinked
        jurnals.sort((a: any, b: any) => {
          const aHasJadwal = a.id_jadwal ? 0 : 1;
          const bHasJadwal = b.id_jadwal ? 0 : 1;
          return aHasJadwal - bHasJadwal;
        });

        for (const jn of jurnals) {
          const r = jn.toJSON ? jn.toJSON() : jn;
          if (!r.tanggal) continue;

          const dStr = moment(r.tanggal).format('YYYY-MM-DD');
          const jmSec = parseTimeToSeconds(r.jam_mulai);
          const jsSec = parseTimeToSeconds(r.jam_selesai);
          const petugasPegawais =
            resourceToPegawaiSet.get(r.id_petugas) || new Set<string>();

          let resolvedSlot: ScheduledSlotInfo | null = null;

          // 1. Jika id_jadwal sudah terisi pada jurnal
          if (r.id_jadwal && jadwalInfoMap.has(r.id_jadwal)) {
            const candidate = jadwalInfoMap.get(r.id_jadwal)!;

            // Cek apakah jurnal ini sebenarnya milik guru petugas sendiri di kelas & hari yang sama
            // pada jam mengajarnya sendiri (akibat salah pilih jam pelajaran sebelum rekonsiliasi)
            let ownBetterMatch: ScheduledSlotInfo | undefined;
            if (
              !petugasPegawais.has(candidate.id_pegawai) &&
              petugasPegawais.size > 0 &&
              r.id_lokasi &&
              jmSec !== null
            ) {
              const isOutsideCandidateWindow =
                candidate.mulaiSec !== null &&
                candidate.selesaiSec !== null &&
                (jmSec < candidate.mulaiSec - 300 ||
                  jmSec > candidate.selesaiSec);

              if (isOutsideCandidateWindow) {
                const classSessions =
                  classDateSessionsMap.get(`${dStr}_${r.id_lokasi}`) || [];
                ownBetterMatch = classSessions.find(
                  (cs) =>
                    petugasPegawais.has(cs.id_pegawai) &&
                    cs.mulaiSec !== null &&
                    cs.selesaiSec !== null &&
                    jmSec >= cs.mulaiSec - 300 &&
                    jmSec <= cs.selesaiSec
                );
              }
            }

            const chosen = ownBetterMatch || candidate;
            if (
              scheduledSessionSet.has(
                `${chosen.id_pegawai}_${dStr}_${chosen.id_jadwal}`
              )
            ) {
              resolvedSlot = chosen;
            }
          }

          // 2. Fallback untuk jurnal yang belum memiliki id_jadwal valid di kelas terjadwal
          if (
            !resolvedSlot &&
            (!r.id_jadwal ||
              (!jadwalInfoMap.has(r.id_jadwal) &&
                r.id_lokasi &&
                allScheduledLokasiSet.has(r.id_lokasi)))
          ) {
            const classSessions = r.id_lokasi
              ? classDateSessionsMap.get(`${dStr}_${r.id_lokasi}`) || []
              : [];

            // 2a. Jadwal milik petugas sendiri dengan kelas + jam_pelajaran persis sama
            if (petugasPegawais.size > 0 && classSessions.length > 0) {
              resolvedSlot =
                classSessions.find(
                  (cs) =>
                    petugasPegawais.has(cs.id_pegawai) &&
                    cs.id_jam_pelajaran === r.id_jam_pelajaran
                ) || null;
            }

            // 2b. Jadwal milik petugas sendiri di kelas & hari yang sama sesuai jam_mulai (mis. JAM01 vs JAM03FULL)
            if (
              !resolvedSlot &&
              petugasPegawais.size > 0 &&
              classSessions.length > 0
            ) {
              const ownClassSessions = classSessions.filter((cs) =>
                petugasPegawais.has(cs.id_pegawai)
              );
              if (ownClassSessions.length > 0) {
                resolvedSlot =
                  ownClassSessions.find(
                    (cs) =>
                      !matchedSessionSlots.has(
                        `${cs.id_pegawai}_${dStr}_${cs.id_jadwal}`
                      ) &&
                      jmSec !== null &&
                      cs.mulaiSec !== null &&
                      cs.selesaiSec !== null &&
                      jmSec >= cs.mulaiSec - 900 &&
                      jmSec <= cs.selesaiSec + 300
                  ) ||
                  ownClassSessions.find(
                    (cs) =>
                      !matchedSessionSlots.has(
                        `${cs.id_pegawai}_${dStr}_${cs.id_jadwal}`
                      )
                  ) ||
                  ownClassSessions[0];
              }
            }

            // 2c. Guru pengganti: kelas + jam_pelajaran cocok dengan jadwal aktif di kelas tersebut
            if (!resolvedSlot && classSessions.length > 0) {
              resolvedSlot =
                classSessions.find(
                  (cs) => cs.id_jam_pelajaran === r.id_jam_pelajaran
                ) ||
                classSessions.find(
                  (cs) =>
                    jmSec !== null &&
                    cs.mulaiSec !== null &&
                    cs.selesaiSec !== null &&
                    jmSec >= cs.mulaiSec - 600 &&
                    jmSec <= cs.selesaiSec
                ) ||
                null;
            }

            // 2d. Fallback berdasarkan petugas + tanggal + id_jam_pelajaran (jika id_lokasi berisi id ruangan fisik)
            if (!resolvedSlot && petugasPegawais.size > 0 && r.id_jam_pelajaran) {
              for (const pId of petugasPegawais) {
                const tSessions =
                  teacherDateSessionsMap.get(`${pId}_${dStr}`) || [];
                const foundByJam = tSessions.find(
                  (ts) =>
                    ts.id_jam_pelajaran === r.id_jam_pelajaran &&
                    !matchedSessionSlots.has(
                      `${ts.id_pegawai}_${dStr}_${ts.id_jadwal}`
                    )
                );
                if (foundByJam) {
                  resolvedSlot = foundByJam;
                  break;
                }
              }
            }
          }

          if (resolvedSlot) {
            const ownerPegawaiId = resolvedSlot.id_pegawai;
            matchedSessionSlots.add(
              `${ownerPegawaiId}_${dStr}_${resolvedSlot.id_jadwal}`
            );

            if (jmSec !== null && jsSec !== null) {
              const diffSec = jsSec - jmSec;
              if (diffSec > 0) {
                teacherSeconds[ownerPegawaiId] =
                  (teacherSeconds[ownerPegawaiId] || 0) + diffSec;
              }
            }
          }
        }

        const sakitRecords = await KesehatanSantri.findAll({
          where: {
            id_pegawai: { [Op.in]: teacherIds },
            is_deleted: false,
            [Op.or]: [
              {
                tanggal_event: {
                  [Op.between]: [
                    moment(startDateStr).startOf('day').toDate(),
                    moment(endDateStr).endOf('day').toDate(),
                  ],
                },
              },
              {
                tanggal_mulai_rawat: {
                  [Op.between]: [
                    moment(startDateStr).startOf('day').toDate(),
                    moment(endDateStr).endOf('day').toDate(),
                  ],
                },
              },
            ],
          },
          attributes: [
            'id_kesehatan',
            'id_pegawai',
            'tanggal_event',
            'tanggal_mulai_rawat',
            'estimasi_hari',
          ],
        });

        const sickDatesPerPegawai: Record<string, Set<string>> = {};
        for (const sk of sakitRecords) {
          const r = sk.toJSON ? sk.toJSON() : sk;
          const pId = r.id_pegawai;
          if (pId) {
            if (!sickDatesPerPegawai[pId])
              sickDatesPerPegawai[pId] = new Set<string>();

            if (r.tanggal_event) {
              sickDatesPerPegawai[pId].add(
                moment(r.tanggal_event).format('YYYY-MM-DD')
              );
            }
            if (r.tanggal_mulai_rawat) {
              const startRawat = moment(r.tanggal_mulai_rawat);
              const days = Math.max(1, r.estimasi_hari || 1);
              for (let i = 0; i < days; i++) {
                sickDatesPerPegawai[pId].add(
                  startRawat.clone().add(i, 'days').format('YYYY-MM-DD')
                );
              }
            }
          }
        }

        const izinRecords = await PerizinanSantri.findAll({
          where: {
            id_pegawai: { [Op.in]: teacherIds },
            deleted_at: null,
            is_canceled: false,
            status_approval: { [Op.ne]: 'Ditolak' },
            [Op.and]: [
              { status_approval: { [Op.ne]: 'Dibatalkan' } },
              {
                [Op.or]: [
                  {
                    tanggal_mulai: { [Op.lte]: endDateStr },
                    tanggal_selesai: { [Op.gte]: startDateStr },
                  },
                  {
                    tanggal_pengajuan: {
                      [Op.between]: [
                        moment(startDateStr).startOf('day').toDate(),
                        moment(endDateStr).endOf('day').toDate(),
                      ],
                    },
                  },
                ],
              },
            ],
          },
          attributes: [
            'id_izin',
            'id_pegawai',
            'jenis_izin',
            'tanggal_mulai',
            'tanggal_selesai',
            'tanggal_pengajuan',
            'status_approval',
          ],
        });

        const izinDatesPerPegawai: Record<string, Set<string>> = {};
        for (const iz of izinRecords) {
          const r = iz.toJSON ? iz.toJSON() : iz;
          const pId = r.id_pegawai;
          if (pId) {
            if (!izinDatesPerPegawai[pId])
              izinDatesPerPegawai[pId] = new Set<string>();

            const tglMulai = r.tanggal_mulai
              ? moment(r.tanggal_mulai)
              : r.tanggal_pengajuan
                ? moment(r.tanggal_pengajuan)
                : null;
            const tglSelesai = r.tanggal_selesai
              ? moment(r.tanggal_selesai)
              : tglMulai;

            if (tglMulai) {
              let cDate = tglMulai.clone();
              const endD = tglSelesai || tglMulai;
              while (cDate.isSameOrBefore(endD, 'day')) {
                const dStr = cDate.format('YYYY-MM-DD');
                if (r.jenis_izin === 'Sakit') {
                  if (!sickDatesPerPegawai[pId])
                    sickDatesPerPegawai[pId] = new Set<string>();
                  sickDatesPerPegawai[pId].add(dStr);
                } else {
                  izinDatesPerPegawai[pId].add(dStr);
                }
                cDate.add(1, 'day');
              }
            }
          }
        }

        for (const pId of teacherIds) {
          const sessions = teacherScheduledSessions[pId] || [];

          for (const ses of sessions) {
            const dStr = ses.date;
            const slotKey = `${pId}_${dStr}_${ses.id_jadwal}`;

            if (matchedSessionSlots.has(slotKey)) {
              teacherMap[pId].hadir += 1;
            } else if (sickDatesPerPegawai[pId]?.has(dStr)) {
              teacherMap[pId].sakit += 1;
            } else if (izinDatesPerPegawai[pId]?.has(dStr)) {
              teacherMap[pId].izin += 1;
            } else {
              teacherMap[pId].alfa += 1;
            }
          }
        }
      } catch (err) {
        console.error('Error computing rekapGuru attendance:', err);
      }
    }

    let result = Object.values(teacherMap).map((g: any) => {
      const jmlAbsen = g.sakit + g.izin + g.alfa;
      const wajibHadir = g.wajib_hadir || 0;
      const hadirCount =
        g.hadir !== undefined ? g.hadir : Math.max(0, wajibHadir - jmlAbsen);
      let kehadiranPersen = 0;

      if (wajibHadir > 0) {
        kehadiranPersen = Math.min(
          100,
          Math.max(0, Math.round((hadirCount / wajibHadir) * 1000) / 10)
        );
      } else if (jmlAbsen === 0) {
        kehadiranPersen = 100;
      }

      const totalSec = teacherSeconds[g.id_pegawai] || 0;
      const totalMin = Math.floor(totalSec / 60);
      const totalJamHours = Math.floor(totalMin / 60);
      const totalJamMins = totalMin % 60;
      const totalJamDecimal = Math.round((totalMin / 60) * 10) / 10;
      const totalJamLabel =
        totalMin > 0
          ? totalJamMins > 0
            ? `${totalJamHours} Jam ${totalJamMins} Menit`
            : `${totalJamHours} Jam`
          : '0 Jam';

      return {
        id_pegawai: g.id_pegawai,
        nip: g.nip,
        nama: g.nama,
        nama_guru: g.nama_guru,
        wajib_hadir: wajibHadir,
        hadir: hadirCount,
        total_hadir: hadirCount,
        sakit: g.sakit,
        izin: g.izin,
        alfa: g.alfa,
        jml_absen: jmlAbsen,
        jml: hadirCount,
        total: hadirCount,
        total_menit: totalMin,
        total_jam: totalJamDecimal,
        total_jam_label: totalJamLabel,
        total_jam_display: totalJamLabel,
        kehadiran_persen: kehadiranPersen,
        persentase_kehadiran: `${kehadiranPersen}%`,
        jadwal_mingguan: g.jadwal_mingguan,
        lembaga_nama: g.lembaga_nama,
      };
    });

    if (data?.keyword) {
      const kw = data.keyword.toLowerCase();
      result = result.filter(
        (item) =>
          item.nama.toLowerCase().includes(kw) ||
          item.nip.toLowerCase().includes(kw)
      );
    }

    result.sort((a, b) => a.nama.localeCompare(b.nama));

    const total = result.length;
    let paginatedRows = result;
    if (data?.offset !== undefined && data?.limit !== undefined) {
      paginatedRows = result.slice(data.offset, data.offset + data.limit);
    }

    return {
      count: total,
      rows: paginatedRows,
      all: result,
      meta: {
        startDate: startDateStr,
        endDate: endDateStr,
        bulanLabel: startDate.locale('id').format('MMMM YYYY'),
      },
    };
  }
}

export const repository = new Repository();
