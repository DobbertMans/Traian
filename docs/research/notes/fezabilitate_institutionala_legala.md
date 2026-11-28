# Urechea: institutional, legal, regulatory and funding feasibility of a civil acoustic drone early-warning network (Tulcea, Galați, Brăila, Danube Delta)

Research date: 28 Nov 2026. This note extends `Evaluare SatProof Proof of Place Urechea/urechea.md` and does not repeat it. Already covered there: incident statistics, SAFE contracts, RO-ALERT complaints (Antena3, RRA, Viața Liberă), Sky Fortress in Lithuania, the Latvia case, ShotSpotter in Chicago, and DIANA/EUDIS at a high level.

Labels used throughout:
- **(snippet):** the claim comes only from a search-result summary; the page itself was not read.
- **estimate:** the author's reasoning or background knowledge, not verified in this session.

Several primary PDFs could not be machine-read in this session: OUG 46/2019 on the ANCOM site (TLS error), the UCPM KAPP call fiche, and the Rețele Electrice pole-rental tariff sheet. Where that matters, it is listed under Gaps.

---

## 1. Institutional roles: who warns civilians about air threats, who triggers RO-ALERT, and can a municipality or operator run its own alerts?

### Takeaway
The warning chain is legally split into three steps:
- **Notification (înștiințare)** is done by IGSU/ISU, based on information from "structures that monitor risk sources". For air threats in practice this means MApN: the National Military Command Centre and the Air Force Staff (SMFA).
- **Warning (avertizare)** is done by central or local public administration, using the specific warning means.
- **RO-ALERT** is run under OUG 46/2019. Messages are entered under a procedure endorsed by DSU and approved by the National Committee for Emergency Situations (CNSU, since renamed the National Committee for Special Emergency Situations, CNSSU).

Municipalities and county councils already own and pay for siren networks, and county ISUs command them. The legal slot that a civil sensor network could fill is therefore "information from the population or from monitoring structures" feeding ISU. It is not a parallel alert issuer. No 2026 change to the RO-ALERT procedure specific to drones was found.

### Cited Findings
**Statutory chain (Law 481/2004 on civil protection, republished MO 192, 7 Mar 2023)**
- Art. 40(1): notification "se realizează de Inspectoratul General pentru Situaţii de Urgenţă sau de serviciile de urgenţă profesioniste, după caz, pe baza informaţiilor primite de la populaţie sau de la structurile care monitorizează sursele de risc" (is done by IGSU or the professional emergency services, based on information received from the population or from the structures that monitor risk sources). Art. 40(2): warning of the population "se realizează de către autorităţile administraţiei publice centrale sau locale … prin mijloacele de avertizare specifice, în baza înştiinţării primite de la structurile abilitate" (is done by central or local public administration, through the specific warning means, based on notification from the authorised structures). — [Legea 481/2004 art. 40 (legeaz.net consolidated)](https://legeaz.net/legea-481-2004-protectia-civila/art-40-instiintarea-avertizarea-si-alarmarea-protectia-populatiei-si-a-bunurilor-materiale)
- The law was republished in Monitorul Oficial no. 192 of 7 Mar 2023. Arts. 40–44 are titled "Înştiinţarea, avertizarea şi alarmarea". Arts. 21–27 cover the duties of public administration authorities. Arts. 28–31 cover the obligations of heads of public institutions and economic operators (headings only were read). — [legeaz.net index](https://legeaz.net/legea-481-2004-protectia-civila/); [AVP informare, 7 Mar 2023](https://avp.ro/wp-content/uploads/2023/03/INFORMARE-07.03.2023.pdf) (snippet)
- The law defines alarm as transmitting warning messages to the population about an imminent disaster or **air attack**. Alarm is done by central or local administration through alarm means, on notice from the competent structures. The detailed rules are in OMAI 1259/2006 (norms for înștiințare, avertizare, prealarmare and alarmare), amended by OMAI 2/2020. — [infocons.ro](https://infocons.ro/pregatirea-pentru-situatii-de-urgenta/) (snippet); [alba24.ro](https://alba24.ro/semnificatia-sunetelor-de-alarmare-a-populatiei-in-caz-de-dezastre-fenomene-extreme-si-alte-situatii-596340.html) (snippet)
- Standardised siren signals: air alarm is 15 sounds of 4 s with 4 s pauses (2 min); air pre-alarm is 3 × 32 s; all-clear is a continuous 2 min. — [infocons.ro, "Alarmarea populației"](https://infocons.ro/?p=77251)
- Citizens' duties under Law 481/2004, as amended by Law 212/2006, include allowing alarm equipment to be installed on privately owned buildings (snippet, from a municipal guide). — [Primăria Curtea de Argeș guide](https://primariacurteadearges.ro/portal/arges/cda/portalcda.nsf/AllByUNID/EDBFF419865224E5C22583140023417A/$FILE/Reguli%20de%20comportare%20in%20cazul%20producerii%20unei%20situatii%20de%20urgenta.pdf)

**RO-ALERT legal basis**
- OUG 72/2017 approved RO-ALERT. OUG 46/2019 set its operating conditions. Messages are entered and sent to phones on public mobile networks under a procedure endorsed by the MAI's Department for Emergency Situations (DSU) and approved by decision of CNSU. Message contents are self-protection recommendations, and not following them does not create liability for the recipient. Phones sold in Romania must have RO-ALERT reception enabled. (Snippet; the primary PDF could not be fetched.) — [OUG 46/2019 (ANCOM copy)](https://www.ancom.ro/uploads/links_files/OUG_46_2019.pdf); [Bursa](https://www.bursa.ro/guvern-sistemul-ro-alert-va-transmite-mesaje-de-avertizare-in-timp-real-prin-telefonul-mobil-48652337) (snippet)
- 11 May 2022: CNSU approved an operational procedure fixing which risk types and severity levels require RO-ALERT. It covers message principles, alert types, drafting criteria, predefined messages, the structures that verify severity, and a process flow. The full text was not published. — [BZI, 11 May 2022](https://www.bzi.ro/cnsu-a-hotarat-sa-schimbe-modul-in-care-se-transmit-mesajele-ro-alert-4449859)

**How drone alerts actually flow (practice, 2023–2026)**
- Raed Arafat (head of DSU), 13 Sep 2023: "Când Ministerul Apărării știe că dronele se îndreaptă spre Ucraina, ne dă zona și noi dăm alertă" (when the Defence Ministry knows drones are heading to Ukraine, it gives us the area and we issue the alert). In areas without mobile coverage, "există echipe care pot să transmită mesajul prin portavoce și sirene" (there are teams that can pass the message by loudspeaker and siren). Some Tulcea border areas had no RO-ALERT reception. — [B1TV, 13 Sep 2023](https://www.b1tv.ro/eveniment/raed-arafat-despre-cum-vor-fi-avertizati-romanii-de-atacurile-cu-drona-acolo-unde-nu-e-semnal-pentru-ro-alert-exista-echipe-care-pot-sa-transmita-mesajul-1356620.html)
- In 2026 reporting, the National Military Command Centre notified IGSU "în vederea instituirii măsurilor de alertare a populației" (so that population alerting measures could be put in place). In another case, IGSU sent alerts after SMFA (MApN) notified a possible drone entry. Authorities stress that an alert does not confirm an incursion (snippets). — [Digi24](https://www.digi24.ro/stiri/nou-mesaj-ro-alert-privind-posibile-drone-pentru-nordul-judetului-tulcea-locuitorii-sfatuiti-sa-se-adaposteasca-4055311); [ProTV](https://stirileprotv.ro/stiri/actualitate/mesaj-ro-alert-pentru-nordul-jude-ului-tulcea-autoritatile-avertizeaza-asupra-unei-posibile-incursiuni-de-drone.html); [Jurnalul de Argeș](https://jurnaluldearges.ro/alerta-dupa-alerta-in-tulcea-patru-mesaje-ro-alert-intr-o-singura-zi-dupa-ce-radarele-armatei-au-detectat-drone-in-apropierea-granitei-473098/)
- Typical message text: "ALARMĂ AERIANĂ (POSIBILĂ INCURSIUNE DE DRONE)", with advice to shelter in cellars or shelters or stay indoors away from windows (snippet). — [Digi24](https://www.digi24.ro/stiri/nou-mesaj-ro-alert-privind-posibile-drone-pentru-nordul-judetului-tulcea-locuitorii-sfatuiti-sa-se-adaposteasca-4055311)
- After the Galați block was hit (May 2026), Arafat said many people had complained that RO-ALERTs disturb residents and tourists, but insisted the messages "nu sunt o glumă" (are not a joke). That night the Galați/Brăila message around 02:00 was the second one, after Tulcea (snippet). — [Ziarul Profit](https://www.ziarulprofit.ro/raed-arafat-prima-reactie-dupa-ce-o-drona-a-lovit-un-bloc-din-galati-populatia-sa-inteleaga-ca-mesajele-ro-alert-trebuie-luate-in-serios/)
- For the Constanța port USV (Jun 2026), Arafat explained that no morning RO-ALERT was sent because the situation was considered under control. The evacuation alert followed the explosion because more drones were suspected (snippet). — [news.ro](https://www.news.ro/social/update-arafat-posibil-existe-drone-aceea-s-dat-mesaj-alert-constanta-tulcea-s-decis-evacuarea-preventiva-zona-coasta-kilometru-plan-rosu-interventie-au-date-mesaje-alert-dimineata-1922403105002026061122469473); [MAI press conference](https://www.mai.gov.ro/conferinta-de-presa-la-sediul-mai-sustinuta-de-seful-dsu-raed-arafat/)
- Secondary procedures are appearing. ISJ Suceava (the county school inspectorate) approved a procedure in Sep 2026 stating that a drone RO-ALERT does not automatically close schools (snippet). — [Crai Nou, 30 Sep 2026](https://www.crainou.ro/2026/09/30/isj-suceava-a-aprobat-procedura-pentru-mesajele-ro-alert-cu-drone/)

**Local siren systems: who owns and pays**
- 7 Oct 2026: Galați County Council bought, from its own budget, a new SONIA central unit for notification, warning and alarm and gave it to ISU Galați. It is "nodul central de unde pot fi comandate electronic sirenele din toate localitățile gălățene" (the central node from which sirens in all Galați localities can be commanded electronically), including for "pericol de atac aerian" (air attack danger). — [Monitorul de Galați, 7 Oct 2026](https://www.monitoruldegalati.ro/stirea-zilei/sonia-va-avertiza-galatenii-in-caz-de-pericol-noua-centrala-de-alarma-publica-a-fost-pusa-in-functiune-la-isu-galati.html). The cost was about 70,000 lei including VAT, and it replaces a 2014 unit with over 25,000 operating hours (snippet). — [Viața Liberă](https://www.viata-libera.ro/actual/264678-pentru-siguranta-galatenilor-o-noua-centrala-de-alarmare-pentru-judetul-galati,-achizitionata-de-consiliul-judetean-pentru-isu-galati); [Antidotul, Oct 2026](https://www.antidotul.ro/administratie-publica/o-noua-centrala-de-alarmare-pentru-judetul-galati-sistemul-va-comanda-sirenele-in-situatii-de-urgenta/10/2026)
- Feb 2026: Primăria Galați awarded Axatel Service a 267,720 lei (excluding VAT) maintenance contract for 5 alarm control units, 40 electronic and 32 electric public sirens. The term is 10 months in 2026, extendable by 2 months into 2027 (snippet). Note that the value sits just under the 270,120 lei direct-award ceiling. — [Viața Liberă](https://www.viata-libera.ro/societate/257252-sirenele-de-alarmare-publica,-verificate-si-reparate) (snippet)
- Tulcea: ISU Delta and Primăria Tulcea announced a public alarm exercise for 4 Mar 2026, which was postponed nationally. — [Primăria Tulcea informare (PDF)](https://www.primariatulcea.ro/wp-content/uploads/2026/03/INFORMARE-EXERCITIU-DE-ALARMARE-PUBLICA-2026.pdf); [Viața Liberă](https://www.viata-libera.ro/eveniment/257649-update-exercitiul-%E2%80%9Emiercurea-sirenelor%E2%80%9D-se-amana) (snippets)
- IGSU has a formal procedure (PS-IGSU-CON-36) for approving audibility studies for siren systems (snippet). — [IGSU PS-36](https://old.igsu.ro/Resources/Documente_Generale/PS_IGSU_CON_36_Avizarea_studiilor_de_audibilitate.pdf)

**MApN's position on unofficial "air pictures"**
- MApN publicly rebutted screenshots from dimap.live "și alte site-uri similare de tip open-source" (and other similar open-source sites). It said they "nu au acces la date radar militare" (have no access to military radar data) and use "estimări, algoritmi predictivi" (estimates, predictive algorithms). It said real risks are communicated only through official channels, with RO-ALERT issued by IGSU. — [Digi24 (undated in fetch; likely 2026, estimate)](https://www.digi24.ro/stiri/reactia-mapn-dupa-ce-pe-retelele-sociale-au-aparut-imagini-care-sugereaza-eronat-prezenta-unor-drone-in-spatiul-aerian-national-3924097)

### Inferences
- The law expects input "de la populaţie sau de la structurile care monitorizează sursele de risc" (from the population or from risk-monitoring structures). A municipal or operator sensor network can legally feed ISU as an information source. ISU (with MApN for air threats) keeps the decision to notify, and public administration keeps the decision to warn. This is the defensible framing for Urechea: a sensor feed into ISU/CJSU, not an alert issuer.
- Municipalities already run sirens under ISU command. A town hall could technically link a local siren to its own detections, but that would bypass the Art. 40 chain and OMAI 1259/2006 (estimate: legally very risky without ISU approval). It would also clash with MApN's stated "official channels only" stance.
- Pushing Urechea detections straight to the public (an app or map) would very likely draw the same public rebuttal MApN gave dimap.live. The map of exposed civil objectives should be an ISU/prefecture dashboard, not a public feed.
- Coverage gaps (Delta localities without mobile signal, alerts spilling into Galați) and alert timing are the documented civil-side problems a hyper-local sensor and siren layer could address. Even then, the trigger stays with MApN and ISU.

### Gaps
- The text of Law 481/2004 Arts. 41–44 and Arts. 21–31 (exact duties of local councils and mayors for sirens, and of operators to install alarm means) was not read. Nor was OMAI 1259/2006 as amended. The specific MApN duty for air-attack notification was not found in the statute text.
- The current CNSU/CNSSU RO-ALERT operational procedure is not public. No 2026 drone-specific change to it was found.
- The primary text of OUG 46/2019 could not be fetched.

---

## 2. Would MApN accept or integrate civilian acoustic data? Precedents and opsec

### Takeaway
No Romanian precedent was found of MApN accepting third-party or civilian sensor feeds. Its public stance (rebutting dimap.live) is defensive. Abroad, Ukraine's volunteer-built acoustic networks feed the national C2. Lithuania bought Sky Fortress as a state contract. Both of these are state-owned pipelines, not municipal ones. A Romanian proposal (INDIGO AirGuard) budgets "coordination with MApN" but is unconfirmed.

### Cited Findings
- MApN said unofficial platforms "nu au acces la date radar militare" (have no access to military radar data) and warned that unverified online interpretations "can distract attention from real alerts". — [Digi24](https://www.digi24.ro/stiri/reactia-mapn-dupa-ce-pe-retelele-sociale-au-aparut-imagini-care-sugereaza-eronat-prezenta-unor-drone-in-spatiul-aerian-national-3924097)
- INDIGO AirGuard, a proposal to turn civil smartphones into an acoustic sensor network, has a pilot budget that includes coordination with MApN and three months of operational evaluation. It is a project presentation, not a confirmed pilot (snippet). — [Intelligence Info](https://www.intelligenceinfo.org/indigo-airguard-transformarea-smartphoneurilor-civile-in-prima-retea-de-avertizare-timpurie-a-dronelor-din-europa/)
- Romanian look-alike: Spectrum Hive, developed around "Ștefan cel Mare" University of Suceava, combines acoustic, RF and camera sensors with AI. No link to MApN was found (snippet). — [Mobilissimo](https://www.mobilissimo.ro/articole-diverse/am-vazut-sistemul-romanesc-care-detecteaza-drone-prin-sunet-radio-si-camere-spectrum-hive-s-a-nascut-la-suceava)
- Lithuanian startup "Drone Radar" turns old phones into acoustic detectors (snippet). — [Digi24](https://www.digi24.ro/stiri/externe/de-la-deseuri-electronice-la-sisteme-de-avertizare-timpurie-un-start-up-lituanian-transforma-telefoanele-vechi-in-detectoare-de-drone-3868995); [Ziare.com](https://ziare.com/tehnologie/android-detectare-drone-2026590)
- An informal GitHub brainstorming note claims civilians or NGOs may do passive detection (acoustic, optical, Remote ID, ADS-B) and report to 112, but may not jam or operate radar without an ANCOM licence. It is not an official source (snippet). — [GitHub drone-brainstorming](https://github.com/balangheorghe/drone-brainstorming)
- Already in prior notes: Ukrainian acoustic arrays feed the Virazh C2 (Janes 2023), Lithuania's SkyFortress contract (LRT, Oct 2026), and NATO's warning that acoustic networks are vulnerable to decoys and cyberattack (JALLC, Jan 2026). See `urechea.md` §2 and §6.
- EU policy encourages civilian-security detection. The Commission's Action Plan on Drone and Counter-Drone Security (COM(2026) 81, 11 Feb 2026) "focuses on the civilian internal security dimension, while complementing … the defence domain". Its detection priority is "boosting detection with AI software technologies and 5G networks". — [European Commission, 11 Feb 2026](https://commission.europa.eu/news-and-media/news/new-plan-counter-drone-threats-2026-02-11_en); [EUR-Lex COM(2026)81](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:52026DC0081)

### Inferences
- Realistic integration path (estimate): data goes to ISU/CJSU as decision support. MApN may be offered a one-way export (for example ASTERIX or a simple JSON feed through a protected channel) but should not be expected to accept it within a hackathon horizon. A connection to classified Air Force C2 would require ORNISS accreditation (see `urechea.md` §3) and usually an integrator.
- Opsec (estimate): a dense public map of sensor locations and of "exposed civil objectives" in Tulcea county is itself sensitive. It reveals coverage holes and target lists. Expect ISU and MApN to require restricted access, no public sensor map, and probably classification of the objective list. Data on critical infrastructure is protected under critical-entity rules (Law 294/2024, §5).
- The EU Action Plan gives a policy hook: civilian internal security plus critical infrastructure. That hook leads to MAI/IGSU and operators, not MApN.

### Gaps
- No MApN or IGSU statement was found on willingness to receive third-party sensor feeds, or on any API or interface standard.
- No Polish or Moldovan precedent was found of municipalities feeding acoustic data to the military (not searched in depth).

---

## 3. Budgets and procurement routes

### Takeaway
A first pilot of tens of nodes fits under the Romanian direct-award ceiling for goods and services: 270,120 lei excluding VAT (about €54k), in force since 2022. A Ministry of Finance draft ordinance from autumn 2026 proposes to reset the thresholds. County councils already buy alarm equipment for ISU from their own budgets (Galați, about 70k lei). Larger deployments need an open procedure or innovation partnership under Law 98/2016, or the defence and security route (OUG 114/2011) if MAI or MApN is the buyer. State C-UAS buyers in 2026 (CNAB airports, Coast Guard) used market consultation and technical demonstrations, which are the entry door for a startup.

### Cited Findings
- Direct-award ceilings: 270,120 lei excluding VAT (about €54,024) for goods and services and 900,400 lei excluding VAT (about €180,080) for works, raised from 135,060 and 450,200 lei respectively. — [Gruia Dufaut](https://www.gruiadufaut.com/en/posts/new-changes-in-public-procurement) (snippet); [Newsweek România, 28 Sep 2026](https://newsweek.ro/economie/plafoane-noi-achizitii-publice-schimba-pragurile-licitatii-atribuiri-directe). Newsweek reports that the Ministry of Finance "a lansat în dezbatere publică un proiect de ordonanță" (put a draft ordinance up for public consultation) resetting the thresholds. Its figures, the article date (a 28 Sep vs "21 Oct" header) and the adoption status are unclear.
- The legal basis is Art. 7(5) of Law 98/2016. — [Legea 98/2016, legislatie.just.ro](https://legislatie.just.ro/Public/DetaliiDocument/228066) (snippet)
- Galați County Council paid for the SONIA siren control unit (about 70k lei) from its own budget for ISU Galați. Primăria Galați pays about 268k lei a year for siren maintenance. — see §1 ([Viața Liberă](https://www.viata-libera.ro/actual/264678-pentru-siguranta-galatenilor-o-noua-centrala-de-alarmare-pentru-judetul-galati,-achizitionata-de-consiliul-judetean-pentru-isu-galati); [Viața Liberă](https://www.viata-libera.ro/societate/257252-sirenele-de-alarmare-publica,-verificate-si-reparate)) (snippets)
- Aug 2026: CN Aeroporturi București (CNAB) launched a market consultation for integrated C-UAS (detect, identify, track, neutralise) for Otopeni and Băneasa. The deadline for proposals was 19 Sep 2026. Requirements include a minimum 5 km detection range and 360° coverage (snippet). — [Monitorul de Vrancea, 24 Aug 2026](https://www.monitoruldevrancea.ro/2026/08/24/cnab-intentioneaza-sa-achizitioneze-sisteme-integrate-de-detectare-identificare-urmarire-si-neutralizare-a-dronelor-pentru-aeroporturile-otopeni-si-baneasa/); [Prompt Media](https://www.promptmedia.ro/2026/08/se-cumpara-sisteme-antidrona-performante-pentru-aeroporturile-otopeni-si-baneasa/)
- 25 Jun 2026: MAI announced that the Coast Guard (Border Police) "a demarat procedurile pentru achiziționarea unor capabilități tehnice destinate detecției și monitorizării dronelor marine" (has started procedures to acquire technical capabilities for detecting and monitoring marine drones), starting with a Black Sea technical demonstration of Ocean Aero's TRITON. No procedure type or budget was stated. — [Juridice.ro, Jun 2026](https://www.juridice.ro/836241/mai-achizitioneaza-un-sistem-de-detectie-a-dronelor-marine.html)
- Covasna County Council funded an IR-sensor rescue drone (about 3.5m lei, 98% non-reimbursable). It is not detection, but it shows county councils co-financing emergency-tech for ISU with EU money (snippet). — [Covasna CJ](https://covasna.info.ro/ro/noi-rectificari-bugetare-in-sedinta-de-joi-a-consiliului-judetean-covasna.html)
- No county council or primărie purchase of a drone *detection* system in 2026 was found. — search result summary (no source; see Gaps)

### Inferences
- Pilot sizing (estimate): 30–60 nodes at €300–800 each plus a server, dashboard and one year of service is about €30–60k. That is at or below the 270,120 lei direct-award ceiling, so a county council or municipality could buy it directly, as Galați does for siren items. This is the fastest legal route. It requires a budget line (a council decision or budget rectification) and ISU's technical agreement.
- Above the ceiling, the options are:
  - a simplified procedure or open tender under Law 98/2016;
  - an innovation partnership under Law 98/2016 (estimate: the law transposes Art. 31 of Directive 2014/24);
  - pre-commercial procurement (PCP), which is exempt from Law 98 as R&D services (estimate).
  A municipality has rarely, if ever, run PCP in Romania (estimate).
- If the buyer is IGSU, MAI or MApN and the contract is security-related, OUG 114/2011 (defence and security procurement) and classification rules apply (estimate). Startups normally enter through market consultations or demonstrations (CNAB and Coast Guard 2026 precedents) and then via an integrator.
- Operators such as CNAB, ports and Nuclearelectrica are sectoral or state-owned entities. They buy under Law 99/2016 (sectoral procurement) or their own security exemptions (estimate).

### Gaps
- The final text and status of the 2026 MF draft ordinance on thresholds were not verified.
- Civil-protection budget lines for Tulcea and Galați county localities, and IGSU's 2026 equipment budget, were not found.
- No example was found of a Romanian municipality using an innovation partnership or PCP.

---

## 4. Funding routes for a startup pilot (2026–2027)

### Takeaway
No 2026 call was found that names acoustic drone warning for civil protection. The best-fitting instrument is the UCPM "Knowledge for Action in Prevention and Preparedness" (KAPP) call. The 2026 round closed 19 May 2026, and the 2027 round is expected on a similar cycle (estimate). It pays 90%, up to €1m, needs 3 partners from 3 countries including a civil-protection authority, and its Priority 2 explicitly covers early warning, critical infrastructure managers and AI. Interreg NEXT RO–MD has active IGSU-led projects but no open 2026 call found. RO–UA's last call (2025) was not civil protection. The EU counter-drone Action Plan (Feb 2026) creates a €250m border-surveillance call and a critical-infrastructure deployment initiative. DIANA 2027 closed 3 Jul 2026. EDF/EUDIS 2026 is not civil counter-drone.

### Cited Findings
**UCPM (civil protection)**
- UCPM-2026-KAPP-PVPP:
  - Budget: €10.6m.
  - Maximum €1,000,000 EU contribution per project, at 90% funding.
  - At least 3 beneficiaries from 3 eligible states. At least one civil-protection or disaster risk management public body must be a beneficiary or associated partner.
  - For-profit companies and SMEs are eligible. Duration 24 months.
  - Opened 18 Feb 2026, deadline 19 May 2026.
  - Priority 2, "Early warning to early action", explicitly covers critical infrastructure managers and AI/ML. Priority 3 covers institutional capacity, including AI-based tools.
  - Security-specific topics are not listed.

  — [EuroAccess call page](https://www.euro-access.eu/en/calls/2722/Knowledge-for-Action-in-Prevention-and-Preparedness-KAPP); [EC call fiche PDF](https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/ucpm/wp-call/2026/call-fiche_ucpm-2026-kapp-pvpp_en.pdf)
- UCPM-2026-TRACK1 (technical assistance for disaster risk management): €6m, deadline 21 Apr 2026. It is for national authorities (snippet). — [Track 1 fiche (EuroAccess)](https://www.euro-access.eu/_media/file/1026_call-fiche_ucpm-2026-track1_en.pdf); [UCP Knowledge Network](https://civil-protection-knowledge-network.europa.eu/UCPM-Track-1-call2026)
- UCPM-2026-KAPP-EX (full-scale exercises) is a separate call (snippet). — [EuroAccess](https://www.euro-access.eu/_media/file/1032_call-fiche_ucpm-2026-kapp-ex_en.pdf)

**Interreg (cross-border)**
- Interreg NEXT RO–MD: IGSU (Romania) leads FLOOD RESCUE (ROMD00074, about €1.66m, running to 2027) with ISU Botoșani and Moldova's IGSU. FLOODWALLS (ROMD00183) is active in 2026. A joint-response contract (IGSU, ISU Iași, IGAv, Hîncești) was signed Sep 2025. The second small-project call opened 23 Apr 2025. No 2026 call was found (snippets). — [IGSU MD FLOOD RESCUE](https://igsu.gov.md/sites/default/files/media/documents/Proiecte/Comunicat_de_presa-Comitet_Director%2CFLODD_RESCUE_July.pdf); [IGSU MD contract signing, Sep 2025](https://igsu.gov.md/sites/default/files/media/documents/2025-09/Semnare_contract_de_finantare_ro.pdf); [Interreg RO–MD](https://interreg.eu/programmes/next-romania-repmoldova/)
- Interreg NEXT RO–UA: earlier projects funded flood and fire intervention and Danube fire management (civil protection objective). The latest call found was for small-scale projects (€15.6m, education and governance, closed 28 Jul 2025). No 2026 civil-protection call was found (snippets). — [KEEP project 31220](https://keep.eu/projects/31220); [Interreg RO–UA small projects call](https://interreg.eu/calls-for-projects/next-romania-ukraine-programme-launches-call-for-small-scale-projects); [fundsforngos](https://www2.fundsforngos.org/latest-funds-for-ngos/interreg-next-romania-ukraine-programme-small-scale-projects-2025/)
- HUSKROUA NEXT second call (risk prevention among its themes): first deadline 29 Jan 2026. Its region does not include Tulcea or Galați (estimate: the programme covers Maramureș and Satu Mare in Romania) (snippet). — [HUSKROUA](https://next.huskroua-cbc.eu/)

**EU security, defence and innovation**
- EU Action Plan on Drone and Counter-Drone Security, COM(2026) 81, 11 Feb 2026:
  - a counter-drone deployment initiative for critical infrastructure and external borders, including a €250m call for land and maritime border surveillance;
  - an EU Counter-Drone Centre of Excellence whose first testing edition focuses on critical infrastructure;
  - about €400m on drone and counter-drone technology;
  - a call for expression of interest (by Q2 2026) for a voluntary counter-drone deployment initiative for critical infrastructure;
  - non-binding CER guidelines with drone-specific guidance for critical entities (Q2 2026);
  - a mission-driven call for interest to start-ups.

  All of this is from snippets; the full text was not readable in this session. — [EUR-Lex COM(2026)81](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:52026DC0081); [EC DEFIS news](https://defence-industry-space.ec.europa.eu/commission-publishes-action-plan-drone-and-counter-drone-security-2026-02-11_en); [Council ST-6262-2026](https://data.consilium.europa.eu/doc/document/ST-6262-2026-INIT/en/pdf)
- The funding instruments named alongside the plan are BMVI (Border Management and Visa Instrument), Horizon Europe and EDF. ISF is not explicitly named in the material found (snippet). — [digital-strategy.ec.europa.eu](https://digital-strategy.ec.europa.eu/en/library/action-plan-drone-and-counter-drone-security)
- EDF 2026: the EUDIS technological challenge is AI-based tactical situational awareness with drone or robot swarms, so not civil C-UAS. EDF non-thematic SME calls ran 11 Feb–29 Sep 2026. The EIC STEP Defence Scale-Up 2026 covers counter-drone (snippets). — [EDF WP 2026 factsheet](https://defence-industry-space.ec.europa.eu/document/download/0e13913e-5397-44c9-9cad-9b2f1327146f_en?filename=EDF+WP+2026+factsheet+v3_1.pdf); [EUDIS](https://eudis.europa.eu/index_en)
- NATO DIANA 2027 challenge call: opened 2 Jun 2026, closed 3 Jul 2026 (12:00 BST). Six challenge areas. The accelerator starts Jan 2027 with €100k initial funding per company (snippets). — [Inventya](https://www.inventya.com/calls/nato-diana-2027-challenge-call); [Tehnopol](https://www.tehnopol.ee/en/nato-diana-opens-new-call-for-applications-across-six-defence-and-security-challenge-areas/); [The Quantum Insider, 2 Jun 2026](https://thequantuminsider.com/2026/06/02/nato-diana-announces-six-new-challenges-to-tackle-evolving-defense-and-security-needs/). The prior note's mention that the DIANA 2027 air-defence challenge lists "low-cost acoustic sensing" stands. — see `urechea.md` §3

### Inferences
- Most realistic stack for late 2026 to 2027 (estimate):
  1. A county council (CJ Tulcea or Galați) buys a small pilot directly for ISU, at or below 270k lei.
  2. A UCPM KAPP 2027 consortium. For example: ISU Delta or IGSU as the civil-protection body, a Moldovan or Bulgarian civil-protection partner, a university, and the startup as SME. Priority 2 wording fits "early warning to early action + critical infrastructure managers".
  3. Interreg NEXT RO–MD or the Black Sea Basin when the next call opens, piggybacking on IGSU's existing RO–MD partnerships.
  4. Calls under the EU counter-drone Action Plan (CER/critical infrastructure track, Centre of Excellence testing) as a test-and-validation route.
  5. DIANA 2028 or EUDIS for the dual-use and defence side.
- Timeline reality (estimate): none of these pays out before mid-to-late 2027. The near-term money is county-council or operator budgets.

### Gaps
- Whether the UCPM 2027 work programme repeats KAPP with similar priorities, and its dates.
- Exact ISF/BMVI calls flowing from the Action Plan, and whether municipalities or operators are eligible.
- ESA BASS, EUSPA (Fundamental Elements / Horizon EUSPA calls) and Horizon Europe Cluster 3 (CL3 2026/2027 infrastructure-protection topics) were not verified in this session.
- PNRR and regional programme (ADR Sud-Est) eligibility for civil-protection sensors was not verified.

---

## 5. Critical-infrastructure operators as buyers: CER/NIS2 obligations and documented C-UAS spending

### Takeaway
Romania transposed the CER Directive through **Law 294/2024 on the resilience of critical entities**:
- CNCPIC had to identify critical entities by 17 Jul 2026.
- Designated entities must run risk assessments and adopt "technical, security and organisational measures", resilience plans, a liaison officer and incident notification.
- Fines are only 10,000–30,000 lei.

The Commission promised drone-specific CER guidance (Q2 2026). So by late 2026 the operators in the region (ports, energy, Neptun Deep, Cernavodă) have a legal hook to consider drone threats. However, no public tender by APDM, Transelectrica, Nuclearelectrica, Petrom or Liberty Galați for drone detection was found. The only documented civilian-operator C-UAS procurement is CNAB (airports, Aug 2026).

### Cited Findings
- Law 294/2024 transposes CER:
  - CNCPIC identifies critical entities, with sectoral authorities.
  - 11 sectors: energy, transport, banking, financial market infrastructures, health, drinking water, wastewater, digital infrastructure, public administration, space, food.
  - Deadline 17 Jul 2026.
  - Obligations: risk assessment, resilience measures, resilience plan, liaison officer, incident notification. Background checks are possible for personnel with access to premises or control systems.
  - Fines: 10,000–30,000 lei for the main failures, 5,000–10,000 lei for lesser ones.

  — [DLA Piper, Jul 2026](https://www.dlapiper.com/en-de/insights/publications/2026/07/deadline-approaching-for-identification-of-critical-entities-in-romania)
- CMS reported Senate approval of the transposition bill (snippet). — [CMS](https://cms.law/en/rou/legal-updates/romanian-senate-approves-draft-law-transposing-eu-directive-on-the-resilience-of-critical-entities)
- NIS2: OUG 155/2024 on cybersecurity was approved by Law 124/2025, which cross-references the critical-entities resilience legislation (snippet). — [Law 124/2025 (Poșta Română copy)](https://www.posta-romana.ro/cnpr-data/_editor/files/sintact-legea-124-2025-pentru-aprobarea-ordonantei%281%29.pdf)
- The EU Action Plan (Feb 2026) promised non-binding CER guidelines on resilience-enhancing measures, with targeted guidance on countering drone threats (Q2 2026). The Centre of Excellence's first testing edition focuses on critical infrastructure (snippets). — [EUR-Lex COM(2026)81](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:52026DC0081)
- CNAB (state airport operator) is buying integrated C-UAS for Otopeni and Băneasa (market consultation, Aug–Sep 2026) (snippet). — [Monitorul de Vrancea](https://www.monitoruldevrancea.ro/2026/08/24/cnab-intentioneaza-sa-achizitioneze-sisteme-integrate-de-detectare-identificare-urmarire-si-neutralizare-a-dronelor-pentru-aeroporturile-otopeni-si-baneasa/)
- Already in prior notes: the port ownership gap (MAI, MApN, SRI, CNAP), BlackTalon testing for Constanța, Mangalia, Brăila and Tulcea ports, and the drone near Neptun Deep works on 20 Aug 2026. — see `urechea.md` §1 and §3

### Inferences
- CER gives operators a compliance reason to assess drone risk. The low fines and the guidance-only nature of the drone measures mean it is a motivation, not a mandate (estimate).
- Operator buyers will want perimeter detection (RF, radar, EO) around one site, not a regional acoustic grid (see `urechea.md` §5). Urechea's operator pitch fits best as a cheap outer acoustic early-warning ring around ports (Galați, Tulcea, Brăila, Sulina) and substations. Liberty Galați is a large industrial site, but its CER status is unknown.
- Whether a given operator is a designated "critical entity" is not public (estimate: designations are usually confidential). A startup cannot easily verify its target list.

### Gaps
- No tender or market consultation was found from APDM Galați, APDM Constanța/CNAPMC, AFDJ Galați, Transelectrica, Nuclearelectrica, OMV Petrom, Chimpex or Liberty Galați for drone detection.
- The list of Romanian critical entities designated by Jul 2026 is not public or was not found.

---

## 6. Legal and regulatory requirements for the network itself

### Takeaway
- **GDPR is the hardest constraint.** The two EU precedents (CNIL against Saint-Étienne, 2019; the Belgian DPA against Antwerp, 2025) show that regulators treat public-space sound capture as personal-data processing. Raw voice is biometric. A city's public-interest basis failed where comprehensible audio was captured. On-device FFT with no audio leaving the device is a strong mitigation but does not by itself take processing outside the GDPR. A DPIA and a clear legal basis via ISU or the municipality are needed. No ANSPDCP guidance was found.
- **Radio is easy.** LoRa at 863–870 MHz is licence-exempt under ANCOM Decision 311/2016 and the RO-IR SRD-01 interface specification.
- **Poles are contractual.** Law 159/2016 gives access rights only to providers of public electronic-communications networks, so a sensor startup must negotiate. ANCOM indicative tariffs exist.
- **The Delta needs ARBDD compliance.** Law 82/1993 binds anyone acting in the reserve to the management plan and regulations. No specific procedure for sensor masts was found.

### Cited Findings
**GDPR and acoustic sensors**
- CNIL (France), letter of 25 Oct 2019 to Saint-Étienne (about 50 sensors to detect "abnormal" sounds such as breaking glass or screeching tyres). The CNIL said that, without a specific legal framework, capturing and analysing sounds in public space breaches data-protection rules, and that a voice is personal data. The city said the sensors would not transmit or record sound. It dropped the experiment on 29 Oct 2019 and asked for legislation (snippets). — [Seban & Associés, 21 Nov 2019](https://www.seban-associes.avocat.fr/lavertissement-de-la-cnil-a-lencontre-du-projet-de-captation-de-bruit-suspect-par-la-ville-de-saint-etienne/?id=98615); [Maire-info](https://www.maire-info.com/securite-police-municipale/la-cnil-juge-illicite-linstallation-de-capteurs-de-sons-dans-les-communes-art26-23543); [Banque des Territoires](https://www.banquedesterritoires.fr/saint-etienne-renonce-linstallation-de-capteurs-de-sons)
- Belgian DPA, Litigation Chamber decision 29/2025 (18 Feb 2025), on Antwerp's noise-pollution sound sensors in the student district (installed 2022, recording continuously). Findings: voice samples are biometric data under Art. 4(14) GDPR, and raw audio may contain Art. 9 sensitive data. The Art. 6(1)(e) public-interest basis failed because high-quality audio with comprehensible conversations exceeded what was necessary, and the Art. 9(2)(g) argument was rejected. The city had promised not to record conversations, but analysis showed it did. Deletion was ordered and a reprimand issued (snippets). — [PwC Legal Belgium](https://www.pwclegal.be/en/news/voices-as-personal-data--belgian-dpa-challenges-antwerp-s-noise-.html); [Cybernews](https://cybernews.com/privacy/antwerp-recorded-public-conversations/); [Decision 29/2025 (copy)](https://dpo-india.com/Resources/Fines_and_Penalties_by_DPAs_on_Privacy_Violations/Belgium-DPA/Decision-on-merits-29-2025-18.02.25.pdf)
- Romania: ANSPDCP sanctioned Bucharest Sector 4 in Mar 2023 over local-police body cameras. Courts annulled the fine (Tribunalul București, upheld by the Bucharest Court of Appeal in 2025). This was public-space recording by a local authority, not audio sensors (snippet). — [Spotmedia](https://spotmedia.ro/stiri/social/cine-are-voie-sa-filmeze-pe-cine-haosul-body-camerelor-politistilor-locali-in-bucuresti)
- Romanian municipal sound networks already exist for noise, not voice. Primăria Capitalei planned 28 fixed and 2 mobile noise stations, about 2.8m lei. There is no indication they capture content (snippets, dates unclear). — [Euronews RO](https://www.euronews.ro/articole/nivelul-de-zgomot-din-bucuresti-monitorizat-prin-30-de-statii-de-masurare-anuntul); [Profit.ro](https://profit.ro/oportunitati/investitie-de-aproximativ-2-8-milioane-de-lei-facuta-de-primaria-capitalei-pentru-montarea-unor-noi-statii-de-masurare-a-zgomotului-18353682); [Digi24](https://www.digi24.ro/stiri/peste-15-milioane-de-bucuresteni-sunt-expusi-la-zgomot-peste-limitele-legale-ce-masuri-a-adoptat-primaria-capitalei-3391785)

**Radio (ANCOM)**
- ANCOM Decision 311/2016 (consolidated Feb 2025) designates bands that need no radio-usage licence for certain equipment categories. The interface specification RO-IR SRD-01 ("non-specific short-range devices", v4) covers 862–863, 863–865, 865–868, 868–868.6, 868.7–869.2 and 869.4–869.65 MHz, updated under EU Implementing Decision 2022/180. EU harmonisation is under Decision 2006/771/EC (snippets). — [ANCOM Decizia 311/2016 consolidated](https://www.ancom.ro/uploads/links_files/Decizia_311_din_2016_consolidata_feb_2025.pdf); [RO-IR SRD-01](https://www.ancom.ro/uploads/links_files/RO_IR_SRD_01_Dispozitive_radio_de_proximitate_nespecifice_v4_ro1.pdf); [EU Implementing Decision 2018/1538](https://eur-lex.europa.eu/eli/dec_impl/2018/1538/oj)

**Pole mounting**
- Law 159/2016 on physical infrastructure for electronic-communications networks obliges network operators that hold poles, towers and ducts to grant access, and they may not refuse it. Access tariffs must let the infrastructure owner recover costs (Art. 19(2)). ANCOM sets indicative tariffs that operators must "take into account to the greatest extent", though they may justify higher rates (snippets). — [Law 159/2016 (EN, ANCOM)](https://www.ancom.ro/en/uploads/links_files/Lege_infrastructura_159_2016_en_.pdf); [Infocons](https://infocons.ro/?p=79079); [ANCOM consultation summary](https://www.ancom.ro/uploads/forms_files/Sinteza_observatiilor_1646643670.pdf)
- ANCOM's list of electricity distributors whose poles may host communications networks includes E-Distribuție Dobrogea SA, now Rețele Electrice Dobrogea, which covers Tulcea (snippet). Rețele Electrice publishes a 2025 tariff sheet for renting assets (9-page PDF, Jan 2025; contents not readable in this session). — [ANCOM distributor list](https://www.ancom.ro/uploads/articles/file/Legea%20infrastructurii%202016/pdf%20ok/Furnizori%20de%20retele%20publice_Contractele%20tarifele%20si%20conditiile%20de%20acces%20pe%20proprietatea%20publica.pdf); [Rețele Electrice tarife 2025 închiriere active](https://www.reteleelectrice.ro/wp-content/uploads/tarife-2025-inchiriere-active.pdf)
- ANCOM has arbitrated pole-access disputes, for example Telekom against Transilvania and Muntenia Nord distributors (snippet). — [ANCOM Decizia 1177/2020](https://www.ancom.ro/uploads/articles/file/Decizie%201177%202020.pdf)

**Danube Delta Biosphere Reserve (ARBDD)**
- Law 82/1993: the reserve's management plan and regulation are binding on ARBDD and on all natural and legal persons that hold or manage land or goods, or carry out activities, in the reserve. ARBDD is listed as a competent authority for development consents in a 2021 act (snippets; current consolidated text not read). — [Senate bill L710/2018](https://senat.ro/legis/PDF%5C2018%5C18L710LP.pdf); [Senate bill L214/2021](https://senat.ro/legis/PDF%5C2021%5C21L214FG.pdf); [FAOLEX](https://faolex.fao.org/docs/pdf/rom216015.pdf)

### Inferences
- **GDPR position for Urechea (estimate).** With on-device FFT, only band energies or class labels plus a timestamp and node ID leave the device, and there is no audio buffer beyond about 1 s in RAM. That is arguably not processing of personal data, because voice content is not reconstructable from coarse FFT features. However:
  1. the device still *captures* audio in public space, and Saint-Étienne's sensors also claimed not to record or transmit;
  2. any "review snippet" feature (sending audio for human verification) would break the argument;
  3. regulators look at what the hardware can do, as Antwerp's promises were not kept.

  Recommended approach:
  - a DPIA under Art. 35 GDPR, since this is systematic monitoring of a public area;
  - a public-interest basis under Art. 6(1)(e) via ISU's civil-protection mandate (Law 481/2004);
  - firmware that cannot store or transmit audio, with an auditable build;
  - spectral resolution limited below speech intelligibility;
  - siting away from homes where possible;
  - public signage;
  - prior consultation with ANSPDCP under Art. 36 if residual risk stays high.
- **Radio (estimate).** LoRa/LoRaWAN at EU868 under the SRD rules needs no ANCOM licence, but devices must respect duty cycle (typically 1% or 0.1% per sub-band) and ERP limits. NB-IoT or LTE-M over Orange, Vodafone or Digi needs no licence either. Placing devices on the market requires RED 2014/53/EU conformity and CE marking. From 1 Aug 2025 the RED delegated act on cybersecurity (EN 18031) applies to internet-connected radio devices. These points are author knowledge, not verified this session.
- **Poles (estimate).** Law 159/2016 rights belong to *providers of public electronic-communications networks*, so a sensor startup does not automatically benefit. Practical routes:
  - the municipality or ISU as asset owner installs on **municipal lighting poles** (concessioned lighting operators; requires a local council decision or agreement);
  - a contract with the distributor (Rețele Electrice Dobrogea for Tulcea, DEER/Electrica for Galați and Brăila, estimate) at its asset-rental tariff, plus electrical safety approval (ATR/avize);
  - existing **siren masts** owned by the primărie or ISU. This is the strongest option because it is already civil-protection infrastructure with power and legal footing.

  Small devices on existing poles generally do not need a building permit under Law 50/1991 (estimate, unverified). Inside the Delta, an ARBDD aviz may still be required.
- **ARBDD (estimate).** Expect an ARBDD aviz or acord for any installation in the reserve, especially in strictly protected or buffer zones. Mounting on existing structures in localities (Sulina, Chilia Veche, Periprava) is far easier than new masts in wetlands. Birds and wetland noise affect performance (see `urechea.md` §4), and ARBDD may impose bird-safety conditions.

### Gaps
- No ANSPDCP opinion on acoustic sensors in public space was found. No EDPB opinion specifically on audio or gunshot sensors was found. Stratumseind (Eindhoven) was not found in results.
- The text of the Rețele Electrice and DEER pole-rental tariffs was not read. Whether either rents to non-telecom IoT operators was not checked.
- The current Law 82/1993 text, the ARBDD regulation and the exact aviz procedure for small equipment were not read.
- Whether the device counts as "surveillance equipment" under other Romanian laws (for example Law 333/2003 on guarding objectives, which requires security-system installers to be licensed by the Police) was not verified. This may matter if an operator buys it as a "security system" (estimate).

---

## 7. Liability for missed or false alerts

### Takeaway
No Romanian case law or doctrine on sensor-network alert liability was found. OUG 46/2019 says recipients bear no liability for not following RO-ALERT advice, but it says nothing on issuer liability. ShotSpotter (prior note) and the documented complaints about RO-ALERT fatigue show the reputational risk. Positioning Urechea as decision support to ISU, which keeps the alert decision, is the main liability shield.

### Cited Findings
- OUG 46/2019: RO-ALERT messages carry self-protection recommendations, and not following them does not engage the recipient's liability (snippet). — [OUG 46/2019](https://www.ancom.ro/uploads/links_files/OUG_46_2019.pdf)
- Under Law 481/2004 Art. 40, the notification and warning decisions sit with IGSU/ISU and public administration, based on information from monitoring structures. — [Legea 481/2004 art. 40](https://legeaz.net/legea-481-2004-protectia-civila/art-40-instiintarea-avertizarea-si-alarmarea-protectia-populatiei-si-a-bunurilor-materiale)
- Arafat (May 2026): many complaints that night-time drone RO-ALERTs disturb residents and tourists (snippet). — [Ziarul Profit](https://www.ziarulprofit.ro/raed-arafat-prima-reactie-dupa-ce-o-drona-a-lovit-un-bloc-din-galati-populatia-sa-inteleaga-ca-mesajele-ro-alert-trebuie-luate-in-serios/)

### Inferences
- Liability model (estimate):
  - Contractually, the vendor supplies a "decision-support information service" with stated detection probability and false-alarm rate, a service-level agreement on availability, and no warranty of detection.
  - The contracting authority (ISU, CJ or primărie) issues any alert under its own legal mandate.
  - Product liability (Law 240/2004 and the new EU Product Liability Directive 2024/2853, which covers software and must be transposed by Dec 2026) could apply if a defect causes harm.
  - Professional indemnity insurance is advisable.
  - Public authorities would still face administrative or tort claims under the Civil Code (Arts. 1349, 1357) if a negligent alert or no alert causes harm.
- A **municipality-triggered siren** from Urechea detections without ISU is the highest-liability configuration and should be avoided.

### Gaps
- No Romanian case law on alert-system liability or on RO-ALERT errors was found.
- Product Liability Directive transposition status in Romania was not checked.

---

## 8. Precedents: municipal sensor and acoustic networks and Romanian drone-detection purchases

### Takeaway
Municipal *acoustic* networks in the EU have twice run into data-protection regulators (Saint-Étienne in 2019, abandoned; Antwerp in 2025, reprimanded). Noise-level monitoring networks such as Bucharest's planned 30 stations are routine and uncontroversial because they measure levels, not content. No Romanian municipality or county council was found buying drone detection. The Romanian C-UAS purchases in 2026 were made by MApN (SAFE), MAI/Coast Guard (marine drones) and CNAB (airports).

### Cited Findings
- Saint-Étienne in 2019 (CNIL warning, project abandoned) and Antwerp in 2025 (Belgian DPA decision 29/2025). — see §6 ([Seban](https://www.seban-associes.avocat.fr/lavertissement-de-la-cnil-a-lencontre-du-projet-de-captation-de-bruit-suspect-par-la-ville-de-saint-etienne/?id=98615); [PwC Legal](https://www.pwclegal.be/en/news/voices-as-personal-data--belgian-dpa-challenges-antwerp-s-noise-.html))
- Bucharest's noise network: 28 fixed and 2 mobile stations (about 2.8m lei; snippets). — [Euronews RO](https://www.euronews.ro/articole/nivelul-de-zgomot-din-bucuresti-monitorizat-prin-30-de-statii-de-masurare-anuntul); [Profit.ro](https://profit.ro/oportunitati/investitie-de-aproximativ-2-8-milioane-de-lei-facuta-de-primaria-capitalei-pentru-montarea-unor-noi-statii-de-masurare-a-zgomotului-18353682)
- Romanian C-UAS buyers in 2026: CNAB (airport C-UAS market consultation, Aug 2026) and MAI Coast Guard (marine-drone detection demonstration, Jun 2026). — [Monitorul de Vrancea](https://www.monitoruldevrancea.ro/2026/08/24/cnab-intentioneaza-sa-achizitioneze-sisteme-integrate-de-detectare-identificare-urmarire-si-neutralizare-a-dronelor-pentru-aeroporturile-otopeni-si-baneasa/); [Juridice.ro](https://www.juridice.ro/836241/mai-achizitioneaza-un-sistem-de-detectie-a-dronelor-marine.html). MApN's SAFE buys are covered in `urechea.md`.
- Ukraine's civilian-volunteer acoustic feeds and Lithuania's state Sky Fortress pilot are covered in `urechea.md` §2.

### Inferences
- Lesson for Urechea (estimate): the Saint-Étienne and Antwerp failures came from (a) no legal basis specific to sound capture, (b) security or nuisance purposes, not life-safety, and (c) content-capable hardware. Urechea can distinguish itself with a life-safety, civil-protection purpose under Law 481/2004, an ISU-led controller, and verifiably feature-only hardware. It still needs a DPIA and should expect scrutiny.
- Being the first municipal drone-detection buyer in Romania is both an opportunity and a barrier. There is no template, no budget line and no ISU procedure for third-party sensor input.

### Gaps
- No search of SEAP/e-licitatie was possible. A municipal purchase described under other terms may exist.
- Gunshot-detection deployments in EU municipalities (for example in the Netherlands or UK) and their DPA treatment were not found.
- No Polish or Moldovan municipal drone-warning sensor deployment was found (not searched in depth).
