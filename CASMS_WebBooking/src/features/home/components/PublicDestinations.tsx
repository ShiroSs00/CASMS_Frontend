import { useState } from 'react'
import { Link } from 'react-router'
import { asianPorts } from '../model/asian-ports'
import styles from './PublicDestinations.module.css'

// Editorial inspiration uses the existing port content, not the full sightseeing catalogue.
const featuredPorts = asianPorts.slice(0, 6)

function FeaturedPortCard({ port }: { port: (typeof asianPorts)[number] }) {
  const [imageFailed, setImageFailed] = useState(false)
  const searchLink = `/cruises?q=${encodeURIComponent(port.location)}`

  return <article className={styles.card}>
    <Link to={searchLink} className={styles.photo} aria-label={`Xem hành trình tại ${port.location}`}>
      <img
        src={imageFailed ? '/images/ports/coastal-excursion.jpg' : port.image}
        alt={imageFailed ? 'Ảnh minh họa hành trình ven biển' : port.alt}
        loading="lazy"
        width="1600"
        height="1067"
        style={{ objectPosition: port.position }}
        onError={() => setImageFailed(true)}
      />
      <span>{imageFailed ? 'Ảnh minh họa' : port.location}</span>
    </Link>
    <div className={styles.copy}>
      <span className={styles.country}>{port.country}</span>
      <h3><Link to={searchLink} className={styles.cardTitleLink}>{port.name}</Link></h3>
      <p>{port.description}</p>
      <Link to={searchLink} className={styles.cardAction}>Tìm hành trình liên quan <span aria-hidden="true">→</span></Link>
    </div>
  </article>
}

export function DestinationDiscovery() {
  return <section className={styles.section} id="destinations" aria-labelledby="destinations-title">
    <div className={styles.heading}>
      <div>
        <p className={styles.eyebrow}>CẢNG BIỂN NỔI BẬT</p>
        <h2 id="destinations-title">Khám phá những bến cảng châu Á.</h2>
        <p>Gợi ý từ {featuredPorts.length} bến cảng đặc sắc. Lịch ghé cảng và khả năng đặt chỗ được xác nhận theo từng chuyến đã công bố.</p>
      </div>
      <Link className={styles.actionButton} to="/cruises">Xem hành trình đã công bố <span aria-hidden="true">→</span></Link>
    </div>
    <div className={styles.results}>
      <div className={styles.grid}>{featuredPorts.map(port => <FeaturedPortCard key={port.id} port={port} />)}</div>
    </div>
    <Link className={styles.credits} to="/images/ports/credits.html" reloadDocument target="_blank" rel="noopener noreferrer">Nguồn ảnh & giấy phép ↗</Link>
  </section>
}
