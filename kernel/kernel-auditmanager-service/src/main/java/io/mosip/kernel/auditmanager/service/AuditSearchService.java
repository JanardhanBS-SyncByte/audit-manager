package io.mosip.kernel.auditmanager.service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

import io.mosip.kernel.auditmanager.dto.AuditCountItem;
import io.mosip.kernel.auditmanager.dto.AuditSearchResponseDto;
import io.mosip.kernel.auditmanager.dto.AuditStatsDto;
import io.mosip.kernel.auditmanager.dto.AuditViewDto;
import io.mosip.kernel.auditmanager.entity.Audit;
import io.mosip.kernel.auditmanager.repository.AuditRepository;
import io.mosip.kernel.auditmanager.util.AuditSearchText;

/**
 * Read-side queries for the Angular dashboard: paged search and volume stats.
 * Time filters use {@code log_dtimes} ({@link Audit#getCreatedAt()}).
 */
@Service
public class AuditSearchService {

	/** Hour bucket key, for example {@code 2026-12-14T15:00}. */
	private static final DateTimeFormatter HOUR = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH':00'");

	/** JPA access to {@code audit.app_audit_log}. */
	@Autowired
	private AuditRepository auditRepository;

	/**
	 * Paged events in {@code [from, to]}. Optional {@code eventType},
	 * {@code applicationId}, and free-text {@code q} are AND-ed. Page size is
	 * clamped to 1–200 (default 50); page index below 0 becomes 0.
	 *
	 * @param from          required, must be before {@code to}
	 * @param to            required, at most 31 days after {@code from}
	 * @param eventType     optional case-insensitive {@code event_type}
	 * @param applicationId optional case-insensitive {@code app_id}
	 * @param q             optional contains-match on name, type, app, module, user, host, description
	 * @param page          zero-based page index
	 * @param size          requested page size
	 * @return total, page, size, and event rows
	 */
	public AuditSearchResponseDto search(LocalDateTime from, LocalDateTime to, String eventType, String applicationId,
			String q, int page, int size) {
		Range range = requireRange(from, to);
		int safePage = Math.max(page, 0);
		int safeSize = size < 1 ? 50 : Math.min(size, 200);
		PageRequest pageable = PageRequest.of(safePage, safeSize, Sort.by(Sort.Direction.DESC, "createdAt"));
		Page<Audit> result = auditRepository.searchPage(range.from, range.to, AuditSearchText.exact(eventType),
				AuditSearchText.exact(applicationId), AuditSearchText.likeContains(q), pageable);
		List<AuditViewDto> events = new ArrayList<>();
		for (Audit audit : result.getContent()) {
			events.add(toView(audit));
		}
		return new AuditSearchResponseDto(result.getTotalElements(), safePage, safeSize, events);
	}

	/**
	 * Totals by event type, application, hour, module, and event name.
	 *
	 * @param from required lower bound
	 * @param to   required upper bound (max 31 days)
	 * @return aggregated counts
	 */
	public AuditStatsDto stats(LocalDateTime from, LocalDateTime to) {
		Range range = requireRange(from, to);
		List<AuditCountItem> byType = toCounts(auditRepository.countByEventType(range.from, range.to));
		List<AuditCountItem> byApp = toCounts(auditRepository.countByApplicationId(range.from, range.to));
		List<AuditCountItem> byModule = topCounts(toCounts(auditRepository.countByModule(range.from, range.to)));
		List<AuditCountItem> byEventName = topCounts(toCounts(auditRepository.countByEventName(range.from, range.to)));
		Map<String, Long> hours = new LinkedHashMap<>();
		long total = 0;
		for (LocalDateTime ts : auditRepository.findCreatedAtBetween(range.from, range.to)) {
			String key = ts.truncatedTo(ChronoUnit.HOURS).format(HOUR);
			hours.merge(key, 1L, Long::sum);
			total++;
		}
		List<AuditCountItem> byHour = new ArrayList<>();
		hours.forEach((name, count) -> byHour.add(new AuditCountItem(name, count)));
		return new AuditStatsDto(total, byType, byApp, byHour, byModule, byEventName);
	}

	/**
	 * One row by {@code log_id} for dashboard deep-link {@code ?logId=}.
	 *
	 * @param logId primary key
	 * @return view DTO
	 * @throws ResponseStatusException 400 when blank, 404 when missing
	 */
	public AuditViewDto get(String logId) {
		if (logId == null || logId.isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "logId is required");
		}
		return auditRepository.findById(logId.trim()).map(AuditSearchService::toView)
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "audit not found"));
	}

	/**
	 * Rejects missing/inverted ranges and windows longer than 31 days.
	 *
	 * @param from lower bound
	 * @param to   upper bound
	 * @return validated pair
	 * @throws ResponseStatusException 400 when the range is invalid
	 */
	private static Range requireRange(LocalDateTime from, LocalDateTime to) {
		if (from == null || to == null || !from.isBefore(to)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "from and to are required (from < to)");
		}
		if (from.plusDays(31).isBefore(to)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "time window must be 31 days or less");
		}
		return new Range(from, to);
	}

	/**
	 * Maps JPQL {@code Object[]} rows {@code [name, count]} to DTOs. Null names
	 * become {@code unknown}.
	 *
	 * @param rows repository group-by rows
	 * @return count items
	 */
	private static List<AuditCountItem> toCounts(List<Object[]> rows) {
		List<AuditCountItem> items = new ArrayList<>();
		for (Object[] row : rows) {
			String name = row[0] == null ? "unknown" : String.valueOf(row[0]);
			long count = ((Number) row[1]).longValue();
			items.add(new AuditCountItem(name, count));
		}
		return items;
	}

	/**
	 * Highest counts first, at most 12 groups (keeps dashboard charts readable).
	 *
	 * @param items grouped counts
	 * @return truncated copy
	 */
	private static List<AuditCountItem> topCounts(List<AuditCountItem> items) {
		List<AuditCountItem> copy = new ArrayList<>(items);
		copy.sort(Comparator.comparingLong(AuditCountItem::getCount).reversed());
		if (copy.size() > 12) {
			return new ArrayList<>(copy.subList(0, 12));
		}
		return copy;
	}

	/**
	 * Flattens an entity into the dashboard row DTO.
	 *
	 * @param audit persisted event
	 * @return view row
	 */
	private static AuditViewDto toView(Audit audit) {
		return new AuditViewDto(audit.getUuid(), audit.getCreatedAt(), audit.getActionTimeStamp(), audit.getEventId(),
				audit.getEventName(), audit.getEventType(), audit.getApplicationId(), audit.getApplicationName(),
				audit.getModuleId(), audit.getModuleName(), audit.getSessionUserId(), audit.getSessionUserName(),
				audit.getHostName(), audit.getHostIp(), audit.getId(), audit.getIdType(), audit.getDescription(),
				audit.getCreatedBy());
	}

	/**
	 * Inclusive time window after {@link #requireRange} checks.
	 *
	 * @param from lower bound
	 * @param to   upper bound
	 */
	private record Range(LocalDateTime from, LocalDateTime to) {
	}
}
