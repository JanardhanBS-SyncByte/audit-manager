package io.mosip.kernel.auditmanager.controller;

import java.time.LocalDateTime;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.mosip.kernel.auditmanager.dto.AuditSearchResponseDto;
import io.mosip.kernel.auditmanager.dto.AuditStatsDto;
import io.mosip.kernel.auditmanager.dto.AuditViewDto;
import io.mosip.kernel.auditmanager.service.AuditSearchService;
import io.mosip.kernel.core.http.ResponseFilter;
import io.mosip.kernel.core.http.ResponseWrapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * Read APIs for the Angular audit dashboard ({@code GET /audits/search},
 * {@code GET /audits/stats}, {@code GET /audits/{logId}}). Does not change frozen
 * {@code POST /audits}.
 */
@RestController
@Tag(name = "Audit manager controller", description = "Rest endpoints which consist of operations related to Audit Management")
public class AuditSearchController {

	/** Search and stats implementation. */
	@Autowired
	private AuditSearchService searchService;

	/**
	 * Paged events in a time window (max 31 days). Optional {@code eventType},
	 * {@code applicationId}, and free-text {@code q} are AND-ed.
	 *
	 * @param from          ISO-8601 lower bound (required)
	 * @param to            ISO-8601 upper bound (required)
	 * @param eventType     optional event type filter
	 * @param applicationId optional application id filter
	 * @param q             optional contains-match on log id, name, type, app, module, user, host, ref, description
	 * @param page          zero-based page, default 0
	 * @param size          page size, default 50, max 200
	 * @return MOSIP {@link ResponseWrapper} of {@link AuditSearchResponseDto}
	 */
	@ResponseFilter
	@Operation(summary = "Search audit events in a time window")
	@GetMapping("/audits/search")
	public ResponseWrapper<AuditSearchResponseDto> search(
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime from,
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime to,
			@RequestParam(required = false) String eventType,
			@RequestParam(required = false) String applicationId,
			@RequestParam(required = false) String q,
			@RequestParam(defaultValue = "0") int page,
			@RequestParam(defaultValue = "50") int size) {
		ResponseWrapper<AuditSearchResponseDto> response = new ResponseWrapper<>();
		response.setResponse(searchService.search(from, to, eventType, applicationId, q, page, size));
		return response;
	}

	/**
	 * Volume by event type, application, and hour for dashboard charts.
	 *
	 * @param from ISO-8601 lower bound (required)
	 * @param to   ISO-8601 upper bound (required)
	 * @return MOSIP {@link ResponseWrapper} of {@link AuditStatsDto}
	 */
	@ResponseFilter
	@Operation(summary = "Audit volume stats for dashboards")
	@GetMapping("/audits/stats")
	public ResponseWrapper<AuditStatsDto> stats(
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime from,
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime to) {
		ResponseWrapper<AuditStatsDto> response = new ResponseWrapper<>();
		response.setResponse(searchService.stats(from, to));
		return response;
	}

	/**
	 * One event by {@code log_id} (dashboard {@code ?logId=} deep-link).
	 *
	 * @param logId primary key
	 * @return MOSIP {@link ResponseWrapper} of {@link AuditViewDto}
	 */
	@ResponseFilter
	@Operation(summary = "Get one audit event by log id")
	@GetMapping("/audits/{logId}")
	public ResponseWrapper<AuditViewDto> get(@PathVariable String logId) {
		ResponseWrapper<AuditViewDto> response = new ResponseWrapper<>();
		response.setResponse(searchService.get(logId));
		return response;
	}
}
